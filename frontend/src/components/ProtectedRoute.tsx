import { Outlet } from 'react-router-dom';
import { useAuth } from 'react-oidc-context';
import { useEffect } from 'react';
import { enableAuth, isRenewError, redirectToLogin } from '../auth/userManager';

const ProtectedRoute = () => {
    const auth = useAuth();
    const renewFailed = isRenewError(auth.error);
    const fatalError = auth.error && !renewFailed ? auth.error : undefined;

    useEffect(() => {
        if (!enableAuth || auth.isLoading || auth.activeNavigator || fatalError) {
            return;
        }
        // Not signed in: go to login, and come back to this page afterwards.
        if (!auth.isAuthenticated) {
            void redirectToLogin();
        }
    }, [auth.isLoading, auth.activeNavigator, auth.isAuthenticated, fatalError]);

    if (!enableAuth) {
        return <Outlet />;
    }

    if (auth.isLoading) {
        return <div>Loading authentication...</div>;
    }

    if (fatalError) {
        return <div>Oops... {fatalError.message}</div>;
    }

    if (!auth.isAuthenticated) {
        return <div>Redirecting to login...</div>;
    }

    return <Outlet />;
};

export default ProtectedRoute;
