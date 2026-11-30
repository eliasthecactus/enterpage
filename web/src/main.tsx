import { StrictMode, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import type { LoginInfo } from '../../shared/schema';
import { api } from './api';
import { Admin } from './pages/Admin';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { usePath } from './router';
import { applyCachedTheme } from './theme';
import './styles.css';

applyCachedTheme();

function App() {
  const path = usePath();

  const onUnauthorized = useCallback(async () => {
    const returnTo = window.location.pathname + window.location.search + window.location.hash;
    const info = await api.get<LoginInfo>('/api/public/login-info').catch(() => null);
    // SSO only: go straight to Microsoft (silent in Edge with a work account).
    if (info?.sso && !info.local) window.location.href = `/auth/login?returnTo=${encodeURIComponent(returnTo)}`;
    else window.location.href = `/login?returnTo=${encodeURIComponent(returnTo)}`;
  }, []);

  if (path === '/login') return <Login />;
  if (path === '/admin') return <Admin onUnauthorized={onUnauthorized} />;
  return <Home onUnauthorized={onUnauthorized} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
