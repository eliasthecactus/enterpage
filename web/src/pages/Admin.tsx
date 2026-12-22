import { useEffect, useMemo, useRef, useState } from 'react';
import {
  SEARCH_PROVIDERS,
  SEVERITIES,
  type AdminAccessInfo,
  type Category,
  type HomeData,
  type Link,
  type SiteConfig,
  type StatusInput,
  type StatusMessage,
} from '../../../shared/schema';
import { api, ApiError, onSessionLost } from '../api';
import { EditIcon, GripIcon, HomeIcon, LogoutIcon, MoveIcon, PlusIcon, TrashIcon, UpIcon, DownIcon } from '../components/Icons';
import { IconPicker } from '../components/IconPicker';
import { LayoutEditor } from '../components/LayoutEditor';
import { CategoryIcon } from '../components/LibIcon';
import { LinkIcon } from '../components/LinkIcon';
import { Modal } from '../components/Overlay';
import { StatusCard } from '../components/StatusList';
import { errorText, useT, type Messages } from '../i18n';
import { navigate } from '../router';
import { applyAccent } from '../theme';
import { formatDateTime, fromLocalInput, looksLikeRange, moveItem, moveLink, slugId, splitRanges, toLocalInput } from '../util';

type Tab = 'branding' | 'search' | 'links' | 'status' | 'defaults' | 'access' | 'backup';

const TABS: { id: Tab; icon: string }[] = [
  { id: 'branding', icon: '🎨' },
  { id: 'search', icon: '🔎' },
  { id: 'links', icon: '🔗' },
  { id: 'status', icon: '📣' },
  { id: 'defaults', icon: '🧩' },
  { id: 'access', icon: '🔒' },
  { id: 'backup', icon: '💾' },
];

/** Messages are kept as functions of the dictionary, so a language switch translates them too. */
type Msg = { kind: 'ok' | 'error'; text: (t: Messages) => string };

type Gate = 'checking' | 'login' | 'loggedOut' | 'ready' | 'unreachable';

/** Entry for /admin: checks the session, shows the login form or the admin panel. */
export function Admin() {
  const t = useT();
  const [gate, setGate] = useState<Gate>('checking');
  // Session ended while the panel is open: the login form covers it, unsaved changes stay.
  const [expired, setExpired] = useState(false);
  const [logins, setLogins] = useState(0);

  useEffect(() => onSessionLost(() => setExpired(true)), []);

  useEffect(() => {
    api
      .get('/api/admin/me')
      .then(() => setGate('ready'))
      // 404: no admin account configured, or this IP is not allowed.
      .catch((err) => setGate(err instanceof ApiError && err.status === 401 ? 'login' : 'unreachable'));
  }, []);

  useEffect(() => {
    if (gate === 'ready') return;
    document.title = t.admin.title;
    // Brand colour on the login form too.
    api
      .get<HomeData>('/api/public/home')
      .then((d) => applyAccent(d.config.branding.accentColor))
      .catch(() => undefined);
  }, [gate, t]);

  if (gate === 'checking') return <div className="center-screen" aria-busy="true" />;
  if (gate === 'unreachable') {
    return (
      <div className="shell center-screen">
        <div className="group" style={{ justifyItems: 'center' }}>
          <p>{t.admin.notReachable}</p>
          <a className="btn" href="/">
            {t.common.toHome}
          </a>
        </div>
      </div>
    );
  }
  if (gate === 'login' || gate === 'loggedOut') return <AdminLogin loggedOut={gate === 'loggedOut'} onLoggedIn={() => setGate('ready')} />;
  return (
    <>
      {expired && (
        <AdminLogin
          expired
          onLoggedIn={() => {
            setExpired(false);
            setLogins((n) => n + 1);
          }}
        />
      )}
      <div hidden={expired}>
        <AdminPanel
          logins={logins}
          onLoggedOut={() => {
            setExpired(false);
            setGate('loggedOut');
          }}
        />
      </div>
    </>
  );
}

function AdminLogin({ loggedOut, expired, onLoggedIn }: { loggedOut?: boolean; expired?: boolean; onLoggedIn: () => void }) {
  const t = useT();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/admin/login', { username, password });
      onLoggedIn();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <main className="login-wrap">
      <form className="card login-card" onSubmit={submit}>
        <header>
          <h1>{t.admin.loginTitle}</h1>
        </header>
        {loggedOut && !error && <div className="ok-box">{t.login.loggedOut}</div>}
        {expired && !error && <div className="warn-box">{t.login.expired}</div>}
        {error != null && (
          <div className="error-box" role="alert">
            {error instanceof ApiError && error.status === 401 ? t.login.invalidCredentials : errorText(error, t)}
          </div>
        )}
        <label className="field">
          <span>{t.login.username}</span>
          <input className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
        </label>
        <label className="field">
          <span>{t.login.password}</span>
          <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        <button className="btn btn-primary ms-btn" disabled={busy}>
          {busy ? t.login.signingIn : t.login.signIn}
        </button>
        <a className="btn btn-ghost" href="/">
          {t.common.toHome}
        </a>
      </form>
    </main>
  );
}

function AdminPanel({ logins, onLoggedOut }: { logins: number; onLoggedOut: () => void }) {
  const t = useT();
  const [saved, setSaved] = useState<SiteConfig | null>(null);
  const [draft, setDraft] = useState<SiteConfig | null>(null);
  const [tab, setTab] = useState<Tab>(() => (window.location.hash.slice(1) as Tab) || 'branding');
  const [msg, setMsg] = useState<Msg | null>(null);
  const [busy, setBusy] = useState(false);
  const loaded = saved !== null;

  // Runs again after a new login only if the first load failed, so a draft is never replaced.
  useEffect(() => {
    if (loaded) return;
    api
      .get<{ config: SiteConfig }>('/api/admin/config')
      .then(({ config }) => {
        setSaved(config);
        setDraft(config);
        applyAccent(config.branding.accentColor);
      })
      .catch((err) => setMsg({ kind: 'error', text: (tt) => errorText(err, tt) }));
  }, [logins, loaded]);

  useEffect(() => {
    document.title = saved?.branding.title ? `${t.admin.title} · ${saved.branding.title}` : t.admin.title;
  }, [saved?.branding.title, t]);

  useEffect(() => {
    if (draft) applyAccent(draft.branding.accentColor);
  }, [draft?.branding.accentColor]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (!draft || !saved) return <div className="center-screen">{msg?.text(t)}</div>;

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { config } = await api.put<{ config: SiteConfig }>('/api/admin/config', draft);
      setSaved(config);
      setDraft(config);
      setMsg({ kind: 'ok', text: (tt) => tt.admin.saved });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return; // login form, then save again
      setMsg({
        kind: 'error',
        text: (tt) => (err instanceof ApiError && err.status === 409 ? tt.admin.conflict : errorText(err, tt)),
      });
    } finally {
      setBusy(false);
    }
  };

  /** After logo upload/delete the server bumps the revision; keep the draft in sync. */
  const onServerConfig = (config: SiteConfig) => {
    setSaved(config);
    setDraft((d) => (d ? { ...d, revision: config.revision, branding: { ...d.branding, hasLogoLight: config.branding.hasLogoLight, hasLogoDark: config.branding.hasLogoDark } } : config));
  };

  const update = (fn: (c: SiteConfig) => SiteConfig) => setDraft((d) => (d ? fn(d) : d));
  const configTab = tab !== 'status' && tab !== 'backup' && tab !== 'access';

  const logout = async () => {
    if (dirty && !confirm(t.admin.discardConfirm)) return;
    await api.post('/api/admin/logout').catch(() => undefined);
    onLoggedOut();
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div>
            <div className="brand-title">{t.admin.title}</div>
            {saved.branding.title && <div className="brand-sub">{saved.branding.title}</div>}
          </div>
        </div>
        <div className="topbar-actions">
          <button
            className="btn"
            onClick={() => {
              if (!dirty || confirm(t.admin.discardConfirm)) navigate('/');
            }}
          >
            <HomeIcon size={16} /> <span className="hide-sm">{t.common.toHome}</span>
          </button>
          <button className="btn btn-ghost" onClick={() => void logout()}>
            <LogoutIcon size={16} /> <span className="hide-sm">{t.admin.logout}</span>
          </button>
        </div>
      </header>

      <div className="admin">
        <nav className="admin-nav" aria-label={t.admin.navLabel}>
          {TABS.map((tab_) => (
            <button
              key={tab_.id}
              aria-current={tab === tab_.id ? 'page' : undefined}
              onClick={() => {
                setTab(tab_.id);
                setMsg(null);
                history.replaceState(null, '', `#${tab_.id}`);
              }}
            >
              <span aria-hidden>{tab_.icon}</span> {t.admin.tabs[tab_.id]}
            </button>
          ))}
        </nav>

        <div>
          {msg && !configTab && <div className={msg.kind === 'ok' ? 'ok-box' : 'error-box'} style={{ marginBottom: 14 }}>{msg.text(t)}</div>}
          {tab === 'branding' && <BrandingTab config={draft} update={update} onServerConfig={onServerConfig} />}
          {tab === 'search' && <SearchTab config={draft} update={update} />}
          {tab === 'links' && <LinksTab config={draft} update={update} />}
          {tab === 'status' && <StatusTab />}
          {tab === 'defaults' && <DefaultsTab config={draft} update={update} />}
          {tab === 'access' && <AccessTab />}
          {tab === 'backup' && <BackupTab dirty={dirty} onImported={(c) => { setSaved(c); setDraft(c); setMsg({ kind: 'ok', text: (tt) => tt.admin.importDone }); }} />}

          {configTab && (
            <div className="savebar">
              <div className="grow">
                {msg ? (
                  <span style={{ color: msg.kind === 'ok' ? 'var(--sev-resolved)' : 'var(--sev-outage)' }}>{msg.text(t)}</span>
                ) : dirty ? (
                  <strong>{t.admin.unsaved}</strong>
                ) : (
                  <span className="muted">
                    {saved.updatedAt ? t.admin.lastSaved(formatDateTime(new Date(saved.updatedAt), t), saved.updatedBy ?? '') : t.admin.noChanges}
                  </span>
                )}
              </div>
              <button className="btn" disabled={!dirty || busy} onClick={() => { setDraft(saved); setMsg(null); }}>
                {t.admin.discard}
              </button>
              <button className="btn btn-primary" disabled={!dirty || busy} onClick={save}>
                {busy ? t.admin.saving : t.admin.save}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

type TabProps = { config: SiteConfig; update: (fn: (c: SiteConfig) => SiteConfig) => void };

// ---------------------------------------------------------------- Branding

function BrandingTab({ config, update, onServerConfig }: TabProps & { onServerConfig: (c: SiteConfig) => void }) {
  const t = useT();
  const tb = t.admin.branding;
  const b = config.branding;
  const set = <K extends keyof SiteConfig['branding']>(k: K, v: SiteConfig['branding'][K]) =>
    update((c) => ({ ...c, branding: { ...c.branding, [k]: v } }));

  return (
    <section className="card panel">
      <header>
        <h2>{t.admin.tabs.branding}</h2>
        <p>
          {tb.intro} {t.admin.contentNote}
        </p>
      </header>
      <div className="form-grid">
        <label className="field">
          <span>{t.common.title}</span>
          <input className="input" value={b.title} maxLength={80} onChange={(e) => set('title', e.target.value)} />
          <small>{tb.titleHint}</small>
        </label>
        <label className="field">
          <span>{tb.pageTitle}</span>
          <input className="input" value={b.pageTitle} maxLength={80} placeholder={b.title || t.common.defaultPageTitle} onChange={(e) => set('pageTitle', e.target.value)} />
          <small>{tb.pageTitleHint}</small>
        </label>
        <label className="field full">
          <span>{tb.subtitle}</span>
          <input className="input" value={b.subtitle} maxLength={160} onChange={(e) => set('subtitle', e.target.value)} />
        </label>
        <label className="field">
          <span>{tb.accent}</span>
          <div className="color-row">
            <input type="color" value={b.accentColor} onChange={(e) => set('accentColor', e.target.value)} aria-label={tb.colorPicker} />
            <input
              className="input"
              value={b.accentColor}
              maxLength={7}
              onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && set('accentColor', e.target.value)}
            />
          </div>
        </label>
        <div className="field">
          <span>{tb.header}</span>
          <label className="check">
            <input type="checkbox" checked={b.showGreeting} onChange={(e) => set('showGreeting', e.target.checked)} /> {tb.allowGreeting}
          </label>
          <label className="check">
            <input type="checkbox" checked={b.showClock} onChange={(e) => set('showClock', e.target.checked)} /> {tb.allowClock}
          </label>
        </div>
        <LogoSlot variant="light" has={b.hasLogoLight} version={config.revision} onServerConfig={onServerConfig} />
        <LogoSlot variant="dark" has={b.hasLogoDark} version={config.revision} onServerConfig={onServerConfig} />
        <label className="field full">
          <span>{tb.footer}</span>
          <textarea className="textarea" value={b.footerText} maxLength={300} onChange={(e) => set('footerText', e.target.value)} placeholder={tb.footerPlaceholder} />
        </label>
      </div>
    </section>
  );
}

function LogoSlot({ variant, has, version, onServerConfig }: { variant: 'light' | 'dark'; has: boolean; version: number; onServerConfig: (c: SiteConfig) => void }) {
  const t = useT();
  const tb = t.admin.branding;
  const [err, setErr] = useState<((t: Messages) => string) | null>(null);
  const [busy, setBusy] = useState(false);
  const name = `logo-${variant}`;

  const upload = async (file: File) => {
    setErr(null);
    if (file.size > 512 * 1024) {
      setErr(() => (tt: Messages) => tt.admin.branding.fileTooLarge);
      return;
    }
    setBusy(true);
    try {
      const { config } = await api.put<{ config: SiteConfig }>(`/api/admin/assets/${name}`, file, file.type || 'image/png');
      onServerConfig(config);
    } catch (e) {
      // 400 here means "not an image".
      setErr(() => (tt: Messages) => (e instanceof ApiError && e.status === 400 ? tt.errors.unsupportedImage : errorText(e, tt)));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const { config } = await api.del<{ config: SiteConfig }>(`/api/admin/assets/${name}`);
      onServerConfig(config);
    } catch (e) {
      setErr(() => (tt: Messages) => errorText(e, tt));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="logo-slot">
      <strong>{variant === 'light' ? tb.logoLight : tb.logoDark}</strong>
      <div className={`logo-preview ${variant}`}>
        {has ? <img src={`/api/public/assets/${name}?v=${version}`} alt="" /> : <span style={{ fontSize: 13 }}>{tb.noLogo}</span>}
      </div>
      <div className="toolbar">
        <label className="btn btn-sm">
          {has ? tb.replace : tb.upload}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            hidden
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = '';
            }}
          />
        </label>
        {has && (
          <button className="btn btn-sm btn-danger" onClick={remove} disabled={busy}>
            {tb.remove}
          </button>
        )}
      </div>
      <small className="faint">
        {tb.logoHint} {variant === 'dark' ? tb.darkFallback : ''}
      </small>
      {err && <div className="error-box">{err(t)}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- Search

function SearchTab({ config, update }: TabProps) {
  const t = useT();
  const ts = t.admin.search;
  const s = config.search;
  const set = (patch: Partial<SiteConfig['search']>) => update((c) => ({ ...c, search: { ...c.search, ...patch } }));
  return (
    <section className="card panel">
      <header>
        <h2>{t.admin.tabs.search}</h2>
        <p>{ts.intro}</p>
      </header>
      <div className="form-grid">
        <label className="check full">
          <input type="checkbox" checked={s.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> {ts.show}
        </label>
        <label className="field">
          <span>{ts.provider}</span>
          <select
            className="select"
            value={s.provider}
            onChange={(e) => {
              const provider = e.target.value as SiteConfig['search']['provider'];
              set(provider === 'custom' ? { provider } : { provider, urlTemplate: SEARCH_PROVIDERS[provider] });
            }}
          >
            <option value="google">Google</option>
            <option value="bing">Bing</option>
            <option value="duckduckgo">DuckDuckGo</option>
            <option value="custom">{ts.custom}</option>
          </select>
        </label>
        <label className="field">
          <span>{ts.template}</span>
          <input className="input" value={s.urlTemplate} disabled={s.provider !== 'custom'} onChange={(e) => set({ urlTemplate: e.target.value })} />
          <small>{ts.templateHint}</small>
        </label>
        <label className="field full">
          <span>{ts.placeholder}</span>
          <input className="input" value={s.placeholder} maxLength={120} placeholder={t.search.placeholder} onChange={(e) => set({ placeholder: e.target.value })} />
          <small>{ts.placeholderHint}</small>
        </label>
        <label className="check">
          <input type="checkbox" checked={s.openInNewTab} onChange={(e) => set({ openInNewTab: e.target.checked })} /> {ts.newTab}
        </label>
        <label className="check">
          <input type="checkbox" checked={s.suggestLinks} onChange={(e) => set({ suggestLinks: e.target.checked })} /> {ts.suggest}
        </label>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Links

/** Data type for drags inside the links tab. Not text/plain, so inputs don't take the drop as text. */
const DND_TYPE = 'application/x-enterpage-item';

type DragItem = { kind: 'link'; catId: string; linkId: string } | { kind: 'cat'; catId: string };
/** Where a drop would land: before link `index` of a category (index = length: at the end), or before category `index`. */
type DropTarget = { kind: 'link'; catId: string; index: number } | { kind: 'cat'; index: number };

/** True when the pointer is in the lower half of the element. */
const lowerHalf = (e: React.DragEvent) => {
  const r = e.currentTarget.getBoundingClientRect();
  return e.clientY > r.top + r.height / 2;
};

function LinksTab({ config, update }: TabProps) {
  const t = useT();
  const tl = t.admin.links;
  const [editing, setEditing] = useState<{ catId: string; link: Link | null } | null>(null);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [drag, setDrag] = useState<DragItem | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const [announce, setAnnounce] = useState('');
  const cats = config.categories;
  const setCats = (fn: (c: Category[]) => Category[]) => update((c) => ({ ...c, categories: fn(c.categories) }));
  const patchCat = (id: string, patch: Partial<Category>) => setCats((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const saveLink = (catId: string, link: Link, originalCat: string | null) => {
    setCats((cs) =>
      cs.map((c) => {
        let links = c.links;
        if (originalCat && c.id === originalCat && originalCat !== catId) links = links.filter((l) => l.id !== link.id);
        if (c.id === catId) {
          links = links.some((l) => l.id === link.id) ? links.map((l) => (l.id === link.id ? link : l)) : [...links, link];
        }
        return { ...c, links };
      }),
    );
    setEditing(null);
  };

  const moveTo = (fromCat: string, link: Link, toCat: string) => {
    const target = cats.find((c) => c.id === toCat);
    if (!target) return;
    setCats((cs) => moveLink(cs, fromCat, link.id, toCat, target.links.length));
    setAnnounce(tl.moved(link.title, target.title));
  };

  const endDrag = () => {
    setDrag(null);
    setDrop(null);
  };

  const startDrag = (e: React.DragEvent, item: DragItem, image?: Element | null) => {
    e.stopPropagation();
    e.dataTransfer.effectAllowed = 'move';
    // Firefox only starts a drag with data set.
    e.dataTransfer.setData(DND_TYPE, item.kind === 'link' ? item.linkId : item.catId);
    if (image) e.dataTransfer.setDragImage(image, 20, 20);
    setDrag(item);
  };

  /** Accepts the drag over this element when it is ours and of the right kind. */
  const accept = (e: React.DragEvent, kind: DragItem['kind'], target: DropTarget) => {
    if (!drag || drag.kind !== kind || !e.dataTransfer.types.includes(DND_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (JSON.stringify(drop) !== JSON.stringify(target)) setDrop(target);
  };

  const onDrop = (e: React.DragEvent) => {
    if (!drag || !drop) return;
    e.preventDefault();
    e.stopPropagation();
    if (drag.kind === 'link' && drop.kind === 'link') {
      const link = cats.find((c) => c.id === drag.catId)?.links.find((l) => l.id === drag.linkId);
      const target = cats.find((c) => c.id === drop.catId);
      setCats((cs) => moveLink(cs, drag.catId, drag.linkId, drop.catId, drop.index));
      if (link && target && drag.catId !== drop.catId) setAnnounce(tl.moved(link.title, target.title));
    } else if (drag.kind === 'cat' && drop.kind === 'cat') {
      const from = cats.findIndex((c) => c.id === drag.catId);
      if (from >= 0) {
        const to = from < drop.index ? drop.index - 1 : drop.index;
        setCats((cs) => moveItem(cs, from, to - from));
      }
    }
    endDrag();
  };

  const linkMark = (catId: string, index: number) =>
    drop?.kind === 'link' && drop.catId === catId && drop.index === index && drag?.kind === 'link';
  const catMark = (index: number) => drop?.kind === 'cat' && drop.index === index && drag?.kind === 'cat';

  return (
    <section className="card panel">
      <header>
        <h2>{t.admin.tabs.links}</h2>
        <p>
          {tl.intro} {t.admin.contentNote}
        </p>
        <small className="muted">{tl.dragHint}</small>
      </header>
      <ClientIpNote />
      <div className="sr-only" aria-live="polite">
        {announce}
      </div>

      {cats.map((c, ci) => (
        <div
          className="admin-cat"
          key={c.id}
          data-dragging={drag?.kind === 'cat' && drag.catId === c.id}
          data-drop-before={catMark(ci)}
          data-drop-after={catMark(ci + 1) && ci === cats.length - 1}
          data-drop-into={drop?.kind === 'link' && drop.catId === c.id && drag?.kind === 'link' && drag.catId !== c.id}
          onDragOver={(e) => {
            if (drag?.kind === 'cat') accept(e, 'cat', { kind: 'cat', index: lowerHalf(e) ? ci + 1 : ci });
            // Anywhere on a category but not on a link: append there.
            else accept(e, 'link', { kind: 'link', catId: c.id, index: c.links.length });
          }}
          onDrop={onDrop}
        >
          <div className="admin-cat-head">
            <span
              className="drag-handle"
              draggable
              title={tl.dragCategory}
              onDragStart={(e) => startDrag(e, { kind: 'cat', catId: c.id }, e.currentTarget.closest('.admin-cat'))}
              onDragEnd={endDrag}
            >
              <GripIcon size={16} />
            </span>
            <button className="icon-btn cat-icon-btn" onClick={() => setEditingCat(c)} aria-label={tl.catIcon}>
              {c.icon ? <CategoryIcon icon={c.icon} size={18} /> : <span className="faint">🙂</span>}
            </button>
            <input className="input" value={c.title} maxLength={80} aria-label={tl.catTitle} onChange={(e) => patchCat(c.id, { title: e.target.value })} />
            <RangesBadge include={c.includeRanges} exclude={c.excludeRanges} />
            <span className="grow" style={{ flex: 1 }} />
            <div className="row-actions">
              <button className="icon-btn" onClick={() => setEditingCat(c)} aria-label={tl.catEdit(c.title)}>
                <EditIcon size={16} />
              </button>
              <button className="icon-btn" disabled={ci === 0} onClick={() => setCats((cs) => moveItem(cs, ci, -1))} aria-label={tl.catUp}>
                <UpIcon size={16} />
              </button>
              <button className="icon-btn" disabled={ci === cats.length - 1} onClick={() => setCats((cs) => moveItem(cs, ci, 1))} aria-label={tl.catDown}>
                <DownIcon size={16} />
              </button>
              <button
                className="icon-btn btn-danger"
                aria-label={tl.catDelete}
                onClick={() => {
                  if (c.links.length === 0 || confirm(tl.catDeleteConfirm(c.title, c.links.length))) {
                    setCats((cs) => cs.filter((x) => x.id !== c.id));
                  }
                }}
              >
                <TrashIcon size={16} />
              </button>
            </div>
          </div>
          <ul className="admin-links">
            {c.links.map((l, li) => (
              <li
                key={l.id}
                draggable
                data-dragging={drag?.kind === 'link' && drag.linkId === l.id && drag.catId === c.id}
                data-drop-before={linkMark(c.id, li)}
                data-drop-after={linkMark(c.id, li + 1) && li === c.links.length - 1}
                onDragStart={(e) => startDrag(e, { kind: 'link', catId: c.id, linkId: l.id })}
                onDragEnd={endDrag}
                onDragOver={(e) => accept(e, 'link', { kind: 'link', catId: c.id, index: lowerHalf(e) ? li + 1 : li })}
                onDrop={onDrop}
              >
                <span className="drag-handle" aria-hidden>
                  <GripIcon size={16} />
                </span>
                <LinkIcon icon={l.icon} url={l.url} title={l.title} />
                <div className="grow">
                  <div className="link-title">
                    {l.title}
                    <RangesBadge include={l.includeRanges} exclude={l.excludeRanges} />
                  </div>
                  <div className="url">{l.url}</div>
                </div>
                <div className="row-actions">
                  <button className="icon-btn" disabled={li === 0} onClick={() => patchCat(c.id, { links: moveItem(c.links, li, -1) })} aria-label={t.common.moveUp}>
                    <UpIcon size={16} />
                  </button>
                  <button className="icon-btn" disabled={li === c.links.length - 1} onClick={() => patchCat(c.id, { links: moveItem(c.links, li, 1) })} aria-label={t.common.moveDown}>
                    <DownIcon size={16} />
                  </button>
                  {cats.length > 1 && <MoveMenu link={l} catId={c.id} categories={cats} onMove={(to) => moveTo(c.id, l, to)} />}
                  <button className="icon-btn" onClick={() => setEditing({ catId: c.id, link: l })} aria-label={tl.editLink(l.title)}>
                    <EditIcon size={16} />
                  </button>
                  <button className="icon-btn btn-danger" onClick={() => patchCat(c.id, { links: c.links.filter((x) => x.id !== l.id) })} aria-label={tl.deleteLink(l.title)}>
                    <TrashIcon size={16} />
                  </button>
                </div>
              </li>
            ))}
            {c.links.length === 0 && <li className="admin-links-empty faint">{tl.emptyCategory}</li>}
            <li>
              <button className="btn btn-sm btn-ghost" onClick={() => setEditing({ catId: c.id, link: null })}>
                <PlusIcon size={15} /> {tl.addLink}
              </button>
            </li>
          </ul>
        </div>
      ))}

      <div>
        <button
          className="btn"
          onClick={() => setCats((cs) => [...cs, { id: slugId('kategorie'), title: tl.newCategory, icon: '', links: [], includeRanges: [], excludeRanges: [] }])}
        >
          <PlusIcon size={16} /> {tl.addCategory}
        </button>
      </div>

      {editing && (
        <LinkForm
          categories={cats}
          catId={editing.catId}
          link={editing.link}
          onCancel={() => setEditing(null)}
          onSave={(catId, link) => saveLink(catId, link, editing.link ? editing.catId : null)}
        />
      )}
      {editingCat && (
        <CategoryForm
          category={editingCat}
          onCancel={() => setEditingCat(null)}
          onSave={(patch) => {
            patchCat(editingCat.id, patch);
            setEditingCat(null);
          }}
        />
      )}
    </section>
  );
}

/** "Move to category" menu: the keyboard and touch way to do what drag and drop does. */
function MoveMenu(props: { link: Link; catId: string; categories: Category[]; onMove: (catId: string) => void }) {
  const tl = useT().admin.links;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div className="move-menu" ref={ref}>
      <button className="icon-btn" aria-haspopup="menu" aria-expanded={open} aria-label={tl.moveTo(props.link.title)} title={tl.moveToShort} onClick={() => setOpen((o) => !o)}>
        <MoveIcon size={16} />
      </button>
      {open && (
        <ul role="menu" aria-label={tl.moveTo(props.link.title)}>
          {props.categories.map((c) => (
            <li key={c.id} role="none">
              <button
                role="menuitem"
                disabled={c.id === props.catId}
                autoFocus={c.id === props.categories.find((x) => x.id !== props.catId)?.id}
                onClick={() => {
                  setOpen(false);
                  props.onMove(c.id);
                }}
              >
                <span className="move-menu-icon">{c.icon ? <CategoryIcon icon={c.icon} size={16} /> : null}</span>
                {c.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Which address the server sees for this browser, plus a warning when a proxy is ignored. */
function ClientIpNote() {
  const ta = useT().admin.access;
  const [info, setInfo] = useState<AdminAccessInfo | null>(null);
  useEffect(() => {
    api.get<AdminAccessInfo>('/api/admin/access').then(setInfo, () => setInfo(null));
  }, []);
  if (!info) return null;
  return (
    <>
      <small className="muted">{ta.serverSees(info.clientIp)}</small>
      {info.ignoredForwardedFor && <div className="warn-box">{ta.proxyWarning(info.clientIp, info.ignoredForwardedFor)}</div>}
    </>
  );
}

function RangesBadge({ include, exclude }: { include: string[]; exclude: string[] }) {
  const tl = useT().admin.links;
  if (include.length === 0 && exclude.length === 0) return null;
  return (
    <span className="badge" style={{ marginLeft: 8, flex: 'none' }} title={tl.rangesBadgeTitle(include, exclude)}>
      {tl.rangesBadge}
    </span>
  );
}

/** The two IP range fields of a link or category. Returns null and an error text when an entry is invalid. */
function useRangeFields(initial: { includeRanges: string[]; excludeRanges: string[] }) {
  const tl = useT().admin.links;
  const [include, setInclude] = useState(initial.includeRanges.join('\n'));
  const [exclude, setExclude] = useState(initial.excludeRanges.join('\n'));
  const fields = (
    <div className="form-grid">
      <label className="field">
        <span>{tl.includeRanges}</span>
        <textarea className="textarea mono" rows={3} value={include} spellCheck={false} placeholder={'10.20.0.0/16'} onChange={(e) => setInclude(e.target.value)} />
        <small>{tl.includeHint}</small>
      </label>
      <label className="field">
        <span>{tl.excludeRanges}</span>
        <textarea className="textarea mono" rows={3} value={exclude} spellCheck={false} placeholder={'10.20.5.0/24'} onChange={(e) => setExclude(e.target.value)} />
        <small>{tl.excludeHint}</small>
      </label>
    </div>
  );
  const read = (): { ranges: { includeRanges: string[]; excludeRanges: string[] } } | { error: string } => {
    const includeRanges = splitRanges(include);
    const excludeRanges = splitRanges(exclude);
    const bad = [...includeRanges, ...excludeRanges].filter((r) => !looksLikeRange(r));
    if (bad.length) return { error: tl.invalidRanges(bad) };
    return { ranges: { includeRanges: includeRanges.slice(0, 50), excludeRanges: excludeRanges.slice(0, 50) } };
  };
  return { fields, read };
}

function CategoryForm(props: { category: Category; onCancel: () => void; onSave: (patch: Partial<Category>) => void }) {
  const t = useT();
  const tl = t.admin.links;
  const [title, setTitle] = useState(props.category.title);
  const [icon, setIcon] = useState(props.category.icon);
  const ranges = useRangeFields(props.category);
  const [err, setErr] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = ranges.read();
    if ('error' in r) {
      setErr(r.error);
      return;
    }
    props.onSave({ title: title.trim() || props.category.title, icon: icon.trim(), ...r.ranges });
  };

  return (
    <Modal
      title={tl.catFormTitle}
      onClose={props.onCancel}
      footer={
        <>
          <button className="btn" onClick={props.onCancel}>{t.common.cancel}</button>
          <button className="btn btn-primary" type="submit" form="cat-form">{t.common.apply}</button>
        </>
      }
    >
      <form id="cat-form" onSubmit={submit} className="group">
        <label className="field">
          <span>{t.common.title}</span>
          <input className="input" value={title} maxLength={80} required autoFocus onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="field">
          <span>{tl.icon}</span>
          <IconPicker
            value={icon}
            onChange={setIcon}
            maxLength={40}
            label={tl.catIcon}
            placeholder={tl.catIconPlaceholder}
            preview={<span className="link-icon lib">{icon ? <CategoryIcon icon={icon} size={18} /> : null}</span>}
          />
        </div>
        {ranges.fields}
        <small className="muted">{tl.catRangesNote}</small>
        {err && <div className="error-box">{err}</div>}
      </form>
    </Modal>
  );
}

function LinkForm(props: { categories: Category[]; catId: string; link: Link | null; onCancel: () => void; onSave: (catId: string, link: Link) => void }) {
  const t = useT();
  const tl = t.admin.links;
  const [catId, setCatId] = useState(props.catId);
  const [l, setL] = useState<Link>(
    props.link ?? { id: '', title: '', url: 'https://', description: '', icon: '', keywords: [], openInNewTab: false, includeRanges: [], excludeRanges: [] },
  );
  const [keywords, setKeywords] = useState(l.keywords.join(', '));
  const ranges = useRangeFields(l);
  const [err, setErr] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const u = new URL(l.url.trim());
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
    } catch {
      setErr(tl.invalidUrl);
      return;
    }
    const r = ranges.read();
    if ('error' in r) {
      setErr(r.error);
      return;
    }
    props.onSave(catId, {
      ...l,
      id: l.id || slugId(l.title),
      title: l.title.trim(),
      url: l.url.trim(),
      keywords: keywords.split(',').map((k) => k.trim()).filter(Boolean).slice(0, 20),
      ...r.ranges,
    });
  };

  return (
    <Modal
      title={props.link ? tl.formEdit : tl.formNew}
      onClose={props.onCancel}
      footer={
        <>
          <button className="btn" onClick={props.onCancel}>{t.common.cancel}</button>
          <button className="btn btn-primary" type="submit" form="link-form">{t.common.apply}</button>
        </>
      }
    >
      <form id="link-form" onSubmit={submit} className="group">
        <label className="field">
          <span>{t.common.title}</span>
          <input className="input" value={l.title} maxLength={80} required autoFocus onChange={(e) => setL({ ...l, title: e.target.value })} />
        </label>
        <label className="field">
          <span>{tl.url}</span>
          <input className="input" value={l.url} required onChange={(e) => setL({ ...l, url: e.target.value })} />
        </label>
        <label className="field">
          <span>{tl.description}</span>
          <input className="input" value={l.description} maxLength={200} onChange={(e) => setL({ ...l, description: e.target.value })} />
        </label>
        <label className="field">
          <span>{tl.category}</span>
          <select className="select" value={catId} onChange={(e) => setCatId(e.target.value)}>
            {props.categories.map((c) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </select>
        </label>
        <div className="field">
          <span>{tl.icon}</span>
          <IconPicker
            value={l.icon}
            // Not from `l`: an import finishes later, and the form may have changed meanwhile.
            onChange={(icon) => setL((cur) => ({ ...cur, icon }))}
            maxLength={500}
            label={tl.icon}
            placeholder={tl.iconPlaceholder}
            faviconUrl={l.url}
            preview={<LinkIcon key={l.icon} icon={l.icon} url={l.url} title={l.title || '?'} />}
          />
          <small>{tl.iconHint}</small>
        </div>
        <label className="field">
          <span>{tl.keywords}</span>
          <input className="input" value={keywords} placeholder={tl.keywordsPlaceholder} onChange={(e) => setKeywords(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={l.openInNewTab} onChange={(e) => setL({ ...l, openInNewTab: e.target.checked })} /> {tl.newTab}
        </label>
        {ranges.fields}
        {err && <div className="error-box">{err}</div>}
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Status

function statusState(m: StatusMessage, now = Date.now()): 'planned' | 'ended' | 'active' {
  if (m.startsAt && Date.parse(m.startsAt) > now) return 'planned';
  if (m.endsAt && Date.parse(m.endsAt) <= now) return 'ended';
  return 'active';
}

function StatusTab() {
  const t = useT();
  const tst = t.admin.status;
  const [list, setList] = useState<StatusMessage[] | null>(null);
  const [editing, setEditing] = useState<StatusMessage | 'new' | null>(null);
  const [err, setErr] = useState<unknown>(null);

  const load = () =>
    api
      .get<{ status: StatusMessage[] }>('/api/admin/status')
      .then((r) => {
        setList(r.status);
        setErr(null);
      })
      .catch((e) => setErr(e));

  useEffect(() => {
    void load();
  }, []);

  const toInput = (m: StatusMessage): StatusInput => ({
    severity: m.severity,
    title: m.title,
    body: m.body,
    service: m.service,
    startsAt: m.startsAt,
    endsAt: m.endsAt,
    pinned: m.pinned,
    dismissible: m.dismissible,
  });

  const endNow = async (m: StatusMessage) => {
    try {
      await api.put(`/api/admin/status/${m.id}`, { ...toInput(m), endsAt: new Date().toISOString() });
      await load();
    } catch (e) {
      setErr(e);
    }
  };

  const markResolved = async (m: StatusMessage) => {
    try {
      const end = new Date(Date.now() + 4 * 3600 * 1000).toISOString();
      await api.put(`/api/admin/status/${m.id}`, { ...toInput(m), severity: 'resolved', dismissible: true, endsAt: end });
      await load();
    } catch (e) {
      setErr(e);
    }
  };

  const remove = async (m: StatusMessage) => {
    if (!confirm(tst.deleteConfirm(m.title))) return;
    try {
      await api.del(`/api/admin/status/${m.id}`);
      await load();
    } catch (e) {
      setErr(e);
    }
  };

  return (
    <section className="card panel">
      <header>
        <h2>{t.admin.tabs.status}</h2>
        <p>{tst.intro}</p>
      </header>
      <div className="toolbar">
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <PlusIcon size={16} /> {tst.add}
        </button>
      </div>
      {err != null && <div className="error-box">{errorText(err, t)}</div>}
      {list && list.length === 0 && <div className="empty-hint">{tst.empty}</div>}
      {list && list.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>{tst.colMessage}</th>
                <th>{tst.colPeriod}</th>
                <th>{tst.colState}</th>
                <th aria-label={tst.colActions} />
              </tr>
            </thead>
            <tbody>
              {list.map((m) => {
                const st = statusState(m);
                return (
                  <tr key={m.id}>
                    <td>
                      <strong>{m.title}</strong>
                      <div className="muted" style={{ fontSize: 13 }}>
                        {t.status.severity[m.severity]}
                        {m.service ? ` · ${m.service}` : ''} · {tst.createdBy(m.createdBy)}
                      </div>
                    </td>
                    <td className="muted" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                      {m.startsAt ? formatDateTime(new Date(m.startsAt), t) : tst.immediately}
                      <br />
                      {m.endsAt ? tst.until(formatDateTime(new Date(m.endsAt), t)) : tst.noEnd}
                    </td>
                    <td>
                      <span className={`state state-${st}`}>{tst[st]}</span>
                    </td>
                    <td>
                      <div className="row-actions" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        {st === 'active' && m.severity !== 'resolved' && (
                          <button className="btn btn-sm" onClick={() => markResolved(m)} title={tst.resolveHint}>
                            {tst.resolve}
                          </button>
                        )}
                        {/* A planned message has nothing to end yet: edit or delete it. */}
                        {st === 'active' && (
                          <button className="btn btn-sm" onClick={() => endNow(m)}>
                            {tst.end}
                          </button>
                        )}
                        <button className="icon-btn" onClick={() => setEditing(m)} aria-label={t.common.edit}>
                          <EditIcon size={16} />
                        </button>
                        <button className="icon-btn btn-danger" onClick={() => remove(m)} aria-label={t.common.delete}>
                          <TrashIcon size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <StatusForm
          initial={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </section>
  );
}

function StatusForm({ initial, onCancel, onSaved }: { initial: StatusMessage | null; onCancel: () => void; onSaved: () => void }) {
  const [s, setS] = useState<StatusInput>(
    initial ?? { severity: 'outage', title: '', body: '', service: '', startsAt: null, endsAt: null, pinned: false, dismissible: true },
  );
  const t = useT();
  const tst = t.admin.status;
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (initial) await api.put(`/api/admin/status/${initial.id}`, s);
      else await api.post('/api/admin/status', s);
      onSaved();
    } catch (e2) {
      setErr(e2);
      setBusy(false);
    }
  };

  const preview: StatusMessage = {
    ...s,
    title: s.title || tst.previewTitle,
    id: 'preview',
    createdAt: initial?.createdAt ?? new Date().toISOString(),
    createdBy: '',
    updatedAt: '',
    updatedBy: '',
  };

  return (
    <Modal
      title={initial ? tst.formEdit : tst.formNew}
      onClose={onCancel}
      footer={
        <>
          <button className="btn" onClick={onCancel}>{t.common.cancel}</button>
          <button className="btn btn-primary" type="submit" form="status-form" disabled={busy}>
            {initial ? t.admin.save : tst.publish}
          </button>
        </>
      }
    >
      <form id="status-form" onSubmit={submit} className="group">
        <div className="form-grid">
          <label className="field">
            <span>{tst.severity}</span>
            <select className="select" value={s.severity} onChange={(e) => setS({ ...s, severity: e.target.value as StatusInput['severity'] })}>
              {SEVERITIES.map((v) => (
                <option key={v} value={v}>{t.status.severity[v]}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{tst.service}</span>
            <input className="input" value={s.service} maxLength={80} placeholder={tst.servicePlaceholder} onChange={(e) => setS({ ...s, service: e.target.value })} />
          </label>
        </div>
        <label className="field">
          <span>{t.common.title}</span>
          <input className="input" value={s.title} maxLength={120} required autoFocus onChange={(e) => setS({ ...s, title: e.target.value })} />
        </label>
        <label className="field">
          <span>{tst.text}</span>
          <textarea className="textarea" value={s.body} maxLength={2000} onChange={(e) => setS({ ...s, body: e.target.value })} placeholder={tst.textPlaceholder} />
          <small>{tst.textHint}</small>
        </label>
        <div className="form-grid">
          <label className="field">
            <span>{tst.start}</span>
            <input className="input" type="datetime-local" value={toLocalInput(s.startsAt)} onChange={(e) => setS({ ...s, startsAt: fromLocalInput(e.target.value) })} />
            <small>{tst.startHint}</small>
          </label>
          <label className="field">
            <span>{tst.endLabel}</span>
            <input className="input" type="datetime-local" value={toLocalInput(s.endsAt)} onChange={(e) => setS({ ...s, endsAt: fromLocalInput(e.target.value) })} />
            <small>{tst.endHint}</small>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.pinned} onChange={(e) => setS({ ...s, pinned: e.target.checked })} /> {tst.pin}
        </label>
        <label className="check">
          <input type="checkbox" checked={s.severity !== 'outage' && s.dismissible} disabled={s.severity === 'outage'} onChange={(e) => setS({ ...s, dismissible: e.target.checked })} />
          <span>
            {tst.dismissible} {s.severity === 'outage' && <span className="faint">{tst.notForOutage}</span>}
          </span>
        </label>
        <div className="field">
          <span>{tst.preview}</span>
          <StatusCard m={preview} />
        </div>
        {err != null && <div className="error-box">{errorText(err, t)}</div>}
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Defaults & features

function DefaultsTab({ config, update }: TabProps) {
  const t = useT();
  const td = t.admin.defaults;
  const f = config.features;
  const setF = (patch: Partial<SiteConfig['features']>) => update((c) => ({ ...c, features: { ...c.features, ...patch } }));
  return (
    <section className="card panel">
      <header>
        <h2>{t.admin.tabs.defaults}</h2>
        <p>{td.intro}</p>
      </header>
      <div className="group">
        <h3 className="section-title" style={{ margin: 0 }}>{td.features}</h3>
        <label className="check">
          <input type="checkbox" checked={f.allowCustomLayout} onChange={(e) => setF({ allowCustomLayout: e.target.checked })} /> {td.allowLayout}
        </label>
        <label className="check">
          <input type="checkbox" checked={f.allowPersonalLinks} onChange={(e) => setF({ allowPersonalLinks: e.target.checked })} /> {td.allowPersonal}
        </label>
        <label className="check">
          <input type="checkbox" checked={f.showAllClear} onChange={(e) => setF({ showAllClear: e.target.checked })} /> {td.showAllClear}
        </label>
        <label className="check">
          <input type="checkbox" checked={f.onboarding} onChange={(e) => setF({ onboarding: e.target.checked })} /> {td.onboarding}
        </label>
        <label className="check">
          <input type="checkbox" checked={f.easterEggs} onChange={(e) => setF({ easterEggs: e.target.checked })} /> {td.easterEggs}
        </label>
      </div>
      <div className="group" style={{ maxWidth: 480 }}>
        <h3 className="section-title" style={{ margin: '8px 0 0' }}>{td.defaultLayout}</h3>
        <LayoutEditor layout={config.defaultLayout} categories={config.categories} onChange={(l) => update((c) => ({ ...c, defaultLayout: l }))} />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Access (IP ranges)

function AccessTab() {
  const t = useT();
  const ta = t.admin.access;
  const [info, setInfo] = useState<AdminAccessInfo | null>(null);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<Msg | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get<AdminAccessInfo>('/api/admin/access')
      .then((i) => {
        setInfo(i);
        setText(i.allowedRanges.join('\n'));
      })
      .catch((e) => setMsg({ kind: 'error', text: (tt) => errorText(e, tt) }));
  }, []);

  const ranges = text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const next = await api.put<AdminAccessInfo>('/api/admin/access', { allowedRanges: ranges });
      setInfo(next);
      setText(next.allowedRanges.join('\n'));
      setMsg({ kind: 'ok', text: (tt) => tt.admin.access.saved });
    } catch (e) {
      setMsg({ kind: 'error', text: (tt) => (e instanceof ApiError && e.status === 422 ? tt.admin.access.lockout : errorText(e, tt)) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card panel">
      <header>
        <h2>{t.admin.tabs.access}</h2>
        <p>{ta.intro}</p>
      </header>
      {info?.managedByEnv && <div className="ok-box">{ta.managedByEnv}</div>}
      {info?.ignoredForwardedFor && <div className="warn-box">{ta.proxyWarning(info.clientIp, info.ignoredForwardedFor)}</div>}
      <label className="field">
        <span>{ta.ranges}</span>
        <textarea
          className="textarea mono"
          rows={6}
          value={text}
          disabled={!info || info.managedByEnv}
          spellCheck={false}
          placeholder={'10.0.0.0/8\n192.168.10.0/24'}
          onChange={(e) => setText(e.target.value)}
        />
        <small>{ta.rangesHint}</small>
      </label>
      {info && (
        <div className="toolbar" style={{ alignItems: 'center' }}>
          <span className="muted" style={{ fontSize: 13 }}>
            {ta.yourIp(info.clientIp)}
          </span>
          {!info.managedByEnv && !ranges.includes(info.clientIp) && (
            <button className="btn btn-sm btn-ghost" onClick={() => setText((v) => `${v.trim()}${v.trim() ? '\n' : ''}${info.clientIp}`)}>
              <PlusIcon size={14} /> {ta.addMine}
            </button>
          )}
        </div>
      )}
      {msg && <div className={msg.kind === 'ok' ? 'ok-box' : 'error-box'}>{msg.text(t)}</div>}
      {info && !info.managedByEnv && (
        <div>
          <button className="btn btn-primary" disabled={busy} onClick={save}>
            {ta.save}
          </button>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Backup

function BackupTab({ dirty, onImported }: { dirty: boolean; onImported: (c: SiteConfig) => void }) {
  const t = useT();
  const tbk = t.admin.backup;
  const [err, setErr] = useState<((t: Messages) => string) | null>(null);
  const [busy, setBusy] = useState(false);

  const importFile = async (file: File) => {
    setErr(null);
    if (dirty && !confirm(tbk.unsavedConfirm)) return;
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setErr(() => (tt: Messages) => tt.admin.backup.notJson);
      return;
    }
    if (!confirm(tbk.replaceConfirm)) return;
    setBusy(true);
    try {
      const res = await api.post<{ config: SiteConfig }>('/api/admin/import', data);
      onImported(res.config);
    } catch (e) {
      setErr(() => (tt: Messages) => (e instanceof ApiError && e.status === 400 ? tt.admin.backup.invalidFile : errorText(e, tt)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card panel">
      <header>
        <h2>{t.admin.tabs.backup}</h2>
        <p>{tbk.intro}</p>
      </header>
      <div className="toolbar">
        <a className="btn" href="/api/admin/export" download>
          {tbk.export}
        </a>
        <label className="btn">
          {busy ? tbk.importing : tbk.import}
          <input
            type="file"
            accept="application/json,.json"
            hidden
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {err && <div className="error-box">{err(t)}</div>}
    </section>
  );
}
