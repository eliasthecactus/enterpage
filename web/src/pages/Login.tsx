import { useEffect, useState } from 'react';
import type { LoginInfo } from '../../../shared/schema';
import { api, ApiError } from '../api';
import { MicrosoftIcon } from '../components/Icons';
import { Logo } from '../components/Logo';
import { applyAccent, usePrefersDark } from '../theme';

export function Login() {
  const [info, setInfo] = useState<LoginInfo | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dark = usePrefersDark() || document.documentElement.getAttribute('data-theme') === 'dark';
  const params = new URLSearchParams(window.location.search);
  const returnTo = params.get('returnTo') ?? '/';

  useEffect(() => {
    api
      .get<LoginInfo>('/api/public/login-info')
      .then((i) => {
        setInfo(i);
        applyAccent(i.accentColor);
        document.title = `Anmelden · ${i.title}`;
      })
      .catch(() => setError('Server nicht erreichbar'));
    if (params.get('error') === 'sso') setError('Die Anmeldung über Microsoft ist fehlgeschlagen. Bitte erneut versuchen.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/auth/local', { username, password });
      window.location.href = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
    } catch (err) {
      setError(err instanceof ApiError && err.status === 429 ? 'Zu viele Versuche. Bitte später erneut versuchen.' : (err as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="login-wrap">
      <div className="card login-card">
        <header>
          {info && <Logo hasLight={info.hasLogoLight} hasDark={info.hasLogoDark} dark={dark} alt="" />}
          <h1>{info?.title ?? 'enterpage'}</h1>
          {info?.subtitle && <div className="muted">{info.subtitle}</div>}
        </header>

        {params.get('loggedOut') && !error && <div className="ok-box">Du wurdest abgemeldet.</div>}
        {error && <div className="error-box" role="alert">{error}</div>}

        {info?.sso && (
          <a className="btn btn-primary ms-btn" href={`/auth/login?returnTo=${encodeURIComponent(returnTo)}`}>
            <MicrosoftIcon /> Mit Microsoft anmelden
          </a>
        )}

        {info?.sso && info.local && <div className="divider">oder lokales Konto</div>}

        {info?.local && (
          <form onSubmit={submit} className="group">
            <label className="field">
              <span>Benutzername</span>
              <input className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus={!info.sso} />
            </label>
            <label className="field">
              <span>Passwort</span>
              <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
            <button className={`btn ${info.sso ? '' : 'btn-primary'} ms-btn`} disabled={busy}>
              {busy ? 'Anmelden …' : 'Anmelden'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
