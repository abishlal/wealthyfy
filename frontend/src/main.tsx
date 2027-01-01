import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from 'react-oidc-context'
import { onSigninCallback, userManager } from './auth/userManager'

createRoot(document.getElementById('root')!).render(
  <AuthProvider userManager={userManager} onSigninCallback={onSigninCallback}>
    <App />
  </AuthProvider>
)
