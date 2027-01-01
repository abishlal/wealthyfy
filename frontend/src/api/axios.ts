import axios from 'axios';
import type { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { enableAuth, getValidAccessToken, redirectToLoginOnce, renewToken } from '../auth/userManager';

const api = axios.create({
    baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000',
    headers: {
        'Content-Type': 'application/json',
    },
});

type RetriableConfig = InternalAxiosRequestConfig & { _authRetried?: boolean; _renewFailed?: boolean };

// Attach a fresh access token to every request, renewing it first if it has
// expired or is about to.
api.interceptors.request.use(async (config) => {
    if (!enableAuth) {
        return config;
    }
    const { token, renewFailed } = await getValidAccessToken();
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    // Remember that renewing just failed, so a 401 goes straight to login
    // instead of trying the same renew again.
    (config as RetriableConfig)._renewFailed = renewFailed;
    return config;
});

// If the backend still says 401, renew the token once and retry the request.
// Only when renewing fails do we send you to the login page, and then back to
// the same page afterwards.
api.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
        const config = error.config as RetriableConfig | undefined;
        if (!enableAuth || !config || error.response?.status !== 401 || config._authRetried) {
            return Promise.reject(error);
        }
        config._authRetried = true;

        const renewed = config._renewFailed ? null : await renewToken();
        if (renewed?.access_token) {
            config.headers.Authorization = `Bearer ${renewed.access_token}`;
            return api(config);
        }

        redirectToLoginOnce();
        return Promise.reject(error);
    }
);

export default api;
