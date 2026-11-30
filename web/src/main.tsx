import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from './i18n';
import { registerServiceWorker } from './offline';
import { Admin } from './pages/Admin';
import { Home } from './pages/Home';
import { usePath } from './router';
import { applyCachedTheme } from './theme';
import './styles.css';

applyCachedTheme();
registerServiceWorker();

function App() {
  const path = usePath();
  return path === '/admin' ? <Admin /> : <Home />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
