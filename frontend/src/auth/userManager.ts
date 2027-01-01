import { UserManager, WebStorageStateStore } from 'oidc-client-ts';
import type { User } from 'oidc-client-ts';

// `offline_access` asks Authentik for a refresh token. With a refresh token,
// oidc-client-ts renews the access token in the background with a plain
// token request instead of a hidden iframe, which is what keeps the session
// alive while you work. Authentik only issues the refresh token when the
// provider also has the "offline_access" scope mapping selected.
const DEFAULT_SCOPE = 'openid profile email offline_access';

export const enableAuth = import.meta.env.VITE_ENABLE_AUTH === 'true';

// True inside the hidden iframe that oidc-client-ts uses for iframe-based
// silent renew. The app should not render (or start another login) there.
export const isInSilentRenewFrame = (() => {
    try {
        return window.self !== window.top;
    } catch {
        return true;
    }
})();

export const userManager = new UserManager({
    authority: import.meta.env.VITE_AUTHENTIK_ISSUER as string,
    client_id: import.meta.env.VITE_AUTHENTIK_CLIENT_ID as string,
    redirect_uri: window.location.origin,
    response_type: 'code',
    scope: (import.meta.env.VITE_AUTHENTIK_SCOPE as string | undefined) || DEFAULT_SCOPE,
    userStore: new WebStorageStateStore({ store: window.localStorage }),
    monitorSession: false,
    // Renew in the background, but never from inside the renew iframe itself.
    automaticSilentRenew: !isInSilentRenewFrame,
    // Start renewing a minute before the access token runs out.
    accessTokenExpiringNotificationTimeInSeconds: 60,
    // Fallback used only when there is no refresh token.
    silent_redirect_uri: window.location.origin,
});

type ReturnState = { returnTo?: string };

export const currentPath = () =>
    window.location.pathname + window.location.search + window.location.hash;

// Full-page login that brings you back to the page you were on.
export const redirectToLogin = () =>
    userManager.signinRedirect({ state: { returnTo: currentPath() } satisfies ReturnState });

// Called by AuthProvider after Authentik redirects back to the app.
export const onSigninCallback = (user: User | undefined) => {
    const state = (user && (user.state as ReturnState | undefined)) || undefined;
    const returnTo =
        state?.returnTo && state.returnTo.startsWith('/') && !state.returnTo.startsWith('//')
            ? state.returnTo
            : window.location.pathname;
    window.history.replaceState({}, document.title, returnTo);
};

let renewInFlight: Promise<User | null> | null = null;

// Renew the access token once, sharing the same request between callers so
// parallel API calls don't each start their own renew.
export const renewToken = (): Promise<User | null> => {
    if (!renewInFlight) {
        renewInFlight = userManager
            .signinSilent()
            .catch((err) => {
                console.warn('Silent token renew failed:', err);
                return null;
            })
            .finally(() => {
                renewInFlight = null;
            });
    }
    return renewInFlight;
};

// Tokens with less than this many seconds left are renewed before use.
const MIN_TOKEN_LIFETIME_SECONDS = 30;

export type TokenResult = { token: string | null; renewFailed: boolean };

// Returns an access token that is valid for at least a short while,
// renewing it first when it has expired or is about to.
export const getValidAccessToken = async (): Promise<TokenResult> => {
    const user = await userManager.getUser();
    if (!user) {
        return { token: null, renewFailed: false };
    }
    const expiresIn = user.expires_in;
    if (!user.expired && (expiresIn === undefined || expiresIn > MIN_TOKEN_LIFETIME_SECONDS)) {
        return { token: user.access_token, renewFailed: false };
    }
    const renewed = await renewToken();
    return renewed?.access_token
        ? { token: renewed.access_token, renewFailed: false }
        : { token: null, renewFailed: true };
};

// Guard against a redirect loop (for example when the backend rejects every
// token because of a config mismatch): at most one forced login per minute.
const LAST_REDIRECT_KEY = 'wealthyfy.lastLoginRedirect';
const REDIRECT_COOLDOWN_MS = 60_000;

export const redirectToLoginOnce = (): boolean => {
    const last = Number(sessionStorage.getItem(LAST_REDIRECT_KEY) || 0);
    if (Date.now() - last < REDIRECT_COOLDOWN_MS) {
        return false;
    }
    sessionStorage.setItem(LAST_REDIRECT_KEY, String(Date.now()));
    void redirectToLogin();
    return true;
};

// True for the error react-oidc-context reports when a background token
// renew fails. That error should not end the session on its own.
export const isRenewError = (error: unknown): boolean =>
    !!error && typeof error === 'object' && (error as { source?: string }).source === 'renewSilent';
