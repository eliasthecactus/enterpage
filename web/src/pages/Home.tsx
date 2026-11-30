import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Bootstrap, Category, Link, SectionId, StatusMessage, UserLayout, UserPrefs } from '../../../shared/schema';
import { api, ApiError, logout } from '../api';
import { ChevronIcon, CloseIcon, LayoutIcon, LogoutIcon, PlusIcon, ShieldIcon, StarIcon } from '../components/Icons';
import { LayoutEditor } from '../components/LayoutEditor';
import { LinkIcon } from '../components/LinkIcon';
import { Logo } from '../components/Logo';
import { Drawer } from '../components/Overlay';
import { Search, type SearchLink } from '../components/Search';
import { StatusCard } from '../components/StatusList';
import { navigate } from '../router';
import { applyAccent, applyTheme, useIsDark } from '../theme';
import { effectiveLayout, formatDate, formatTime, greeting, orderedCategories, slugId, WEEKDAYS } from '../util';

const STATUS_POLL_MS = 60_000;

export function Home({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [data, setData] = useState<Bootstrap | null>(null);
  const [prefs, setPrefs] = useState<UserPrefs | null>(null);
  const [status, setStatus] = useState<StatusMessage[]>([]);
  const [error, setError] = useState('');
  const [customizing, setCustomizing] = useState(false);
  const saveTimer = useRef<number>(undefined);

  useEffect(() => {
    api
      .get<Bootstrap>('/api/bootstrap')
      .then((b) => {
        setData(b);
        setPrefs(b.prefs);
        setStatus(b.status);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else setError('Die Startseite konnte nicht geladen werden.');
      });
  }, [onUnauthorized]);

  // Keep status fresh without a reload. Pauses while the tab is hidden.
  useEffect(() => {
    if (!data) return;
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      api
        .get<{ status: StatusMessage[] }>('/api/status')
        .then((r) => setStatus(r.status))
        .catch((err) => err instanceof ApiError && err.status === 401 && onUnauthorized());
    };
    const id = window.setInterval(tick, STATUS_POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [data, onUnauthorized]);

  const config = data?.config;
  const layout = useMemo(() => (config && prefs ? effectiveLayout(config, prefs) : null), [config, prefs]);
  const isDark = useIsDark(layout?.theme ?? 'system');

  useEffect(() => {
    if (!config) return;
    applyAccent(config.branding.accentColor);
    document.title = config.branding.pageTitle || config.branding.title;
  }, [config]);

  useEffect(() => {
    if (layout) applyTheme(layout.theme);
  }, [layout?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  const updatePrefs = useCallback((next: UserPrefs) => {
    setPrefs(next);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      api.put('/api/prefs', next).catch(() => setError('Einstellungen konnten nicht gespeichert werden.'));
    }, 500);
  }, []);

  if (error && !data) return <div className="center-screen">{error}</div>;
  if (!data || !config || !prefs || !layout) return <div className="center-screen" aria-busy="true" />;

  const { user } = data;
  const hasOutage = status.some((m) => m.severity === 'outage');
  const linkById = new Map(config.categories.flatMap((c) => c.links.map((l) => [l.id, l] as const)));
  const favorites = prefs.favorites.map((id) => linkById.get(id)).filter((l): l is Link => !!l);
  const visibleStatus = status.filter((m) => !(m.dismissible && m.severity !== 'outage' && prefs.dismissedStatus.includes(m.id)));

  const toggleFavorite = (id: string) =>
    updatePrefs({
      ...prefs,
      favorites: prefs.favorites.includes(id) ? prefs.favorites.filter((x) => x !== id) : [...prefs.favorites, id],
    });

  const setLayout = (l: UserLayout) => updatePrefs({ ...prefs, layout: l });

  const searchLinks: SearchLink[] = [
    ...config.categories.flatMap((c) => c.links.map((l) => ({ ...l, category: c.title }))),
    ...(config.features.allowPersonalLinks ? prefs.personalLinks.map((l) => ({ ...l, category: 'Eigene Links' })) : []),
  ];

  const renderSection = (id: SectionId) => {
    switch (id) {
      case 'status':
        if (visibleStatus.length === 0) {
          return config.features.showAllClear ? (
            <div className="all-clear" key={id}>
              <span className="dot" /> Alle Systeme in Betrieb
            </div>
          ) : null;
        }
        return (
          <section key={id} aria-label="Statusmeldungen" className="status-list">
            {visibleStatus.map((m) => (
              <StatusCard
                key={m.id}
                m={m}
                onDismiss={
                  m.dismissible && m.severity !== 'outage'
                    ? () => updatePrefs({ ...prefs, dismissedStatus: [...prefs.dismissedStatus, m.id].slice(-200) })
                    : undefined
                }
              />
            ))}
          </section>
        );
      case 'search':
        return config.search.enabled ? <Search key={id} search={config.search} links={searchLinks} /> : null;
      case 'favorites':
        if (favorites.length === 0) return null;
        return (
          <section key={id} aria-labelledby="fav-title">
            <h2 className="section-title" id="fav-title">
              <StarIcon size={14} filled /> Favoriten
            </h2>
            <div className="tiles tiles-standalone">
              {favorites.map((l) => (
                <LinkTile key={l.id} link={l} favorite onToggle={() => toggleFavorite(l.id)} />
              ))}
            </div>
          </section>
        );
      case 'links':
        return <LinksSection key={id} categories={config.categories} layout={layout} prefs={prefs} onToggleFavorite={toggleFavorite} onLayout={setLayout} />;
      case 'personal':
        if (!config.features.allowPersonalLinks) return null;
        return (
          <section key={id} aria-labelledby="personal-title">
            <h2 className="section-title" id="personal-title">
              Eigene Links
            </h2>
            {prefs.personalLinks.length === 0 ? (
              <button className="empty-hint btn-ghost" style={{ width: '100%', cursor: 'pointer' }} onClick={() => setCustomizing(true)}>
                Eigene Links unter "Layout anpassen" hinzufügen
              </button>
            ) : (
              <div className="tiles tiles-standalone">
                {prefs.personalLinks.map((l) => (
                  <div className="tile" key={l.id}>
                    <a href={l.url}>
                      <LinkIcon url={l.url} title={l.title} big />
                      <span className="link-title">{l.title}</span>
                    </a>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
    }
  };

  const sectionsToShow = layout.sections.filter((s) => s.visible || (s.id === 'status' && hasOutage));

  return (
    <div className={`shell density-${layout.density}`}>
      <header className="topbar">
        <a className="brand" href="/">
          <Logo hasLight={config.branding.hasLogoLight} hasDark={config.branding.hasLogoDark} dark={isDark} version={config.revision} alt="" />
          <div style={{ minWidth: 0 }}>
            <div className="brand-title">{config.branding.title}</div>
            {config.branding.subtitle && <div className="brand-sub">{config.branding.subtitle}</div>}
          </div>
        </a>
        <div className="topbar-actions">
          {config.features.allowCustomLayout && (
            <button className="btn btn-ghost" onClick={() => setCustomizing(true)}>
              <LayoutIcon /> <span className="hide-sm">Layout</span>
            </button>
          )}
          <UserMenu name={user.name} email={user.email} isAdmin={user.isAdmin} />
        </div>
      </header>

      {(layout.showGreeting && config.branding.showGreeting) || (layout.showClock && config.branding.showClock) ? (
        <Hero name={user.firstName} showGreeting={layout.showGreeting && config.branding.showGreeting} showClock={layout.showClock && config.branding.showClock} />
      ) : null}

      {error && (
        <div className="error-box" role="alert" style={{ margin: '12px 0' }}>
          {error}
        </div>
      )}

      <div className="sections" style={{ marginTop: 24 }}>
        {sectionsToShow.map((s) => renderSection(s.id))}
      </div>

      {config.branding.footerText && <footer className="footer">{config.branding.footerText}</footer>}

      {customizing && (
        <CustomizePanel
          layout={layout}
          prefs={prefs}
          categories={config.categories}
          allowPersonal={config.features.allowPersonalLinks}
          lockStatus={hasOutage}
          onPrefs={updatePrefs}
          onReset={() => updatePrefs({ ...prefs, layout: undefined })}
          onClose={() => setCustomizing(false)}
        />
      )}
    </div>
  );
}

function Hero({ name, showGreeting, showClock }: { name: string; showGreeting: boolean; showClock: boolean }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="hero">
      {showGreeting && (
        <h1>
          {greeting(now)}, {name}
        </h1>
      )}
      {showClock && (
        <div className="clock">
          {WEEKDAYS[now.getDay()]}, {formatDate(now)} · {formatTime(now)} Uhr
        </div>
      )}
    </div>
  );
}

function UserMenu({ name, email, isAdmin }: { name: string; email: string; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <div className="menu" ref={ref}>
      <button className="icon-btn" style={{ width: 'auto' }} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} aria-label="Benutzermenü">
        <span className="avatar">{initials}</span>
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          <div className="menu-head">
            <strong>{name}</strong>
            {email && <div className="muted" style={{ fontSize: 13 }}>{email}</div>}
          </div>
          {isAdmin && (
            <button role="menuitem" onClick={() => navigate('/admin')}>
              <ShieldIcon /> Administration
            </button>
          )}
          <button role="menuitem" onClick={() => void logout()}>
            <LogoutIcon /> Abmelden
          </button>
        </div>
      )}
    </div>
  );
}

function LinkTile({ link, favorite, onToggle }: { link: Link; favorite: boolean; onToggle: () => void }) {
  return (
    <div className="tile">
      <a href={link.url} target={link.openInNewTab ? '_blank' : undefined} rel={link.openInNewTab ? 'noopener noreferrer' : undefined} title={link.description || link.title}>
        <LinkIcon icon={link.icon} url={link.url} title={link.title} big />
        <span className="link-title">{link.title}</span>
      </a>
      <button className="icon-btn star" aria-pressed={favorite} aria-label={favorite ? `${link.title} aus Favoriten entfernen` : `${link.title} zu Favoriten`} onClick={onToggle}>
        <StarIcon size={15} filled={favorite} />
      </button>
    </div>
  );
}

function LinksSection(props: {
  categories: Category[];
  layout: UserLayout;
  prefs: UserPrefs;
  onToggleFavorite: (id: string) => void;
  onLayout: (l: UserLayout) => void;
}) {
  const { layout, prefs } = props;
  const cats = orderedCategories(props.categories, layout).filter((c) => !layout.hiddenCategories.includes(c.id) && c.links.length > 0);
  if (cats.length === 0) return null;
  const colClass = layout.columns === 'auto' ? '' : ` cols-${layout.columns}`;

  const toggleCollapse = (id: string) => {
    const collapsed = layout.collapsedCategories.includes(id);
    props.onLayout({
      ...layout,
      collapsedCategories: collapsed ? layout.collapsedCategories.filter((x) => x !== id) : [...layout.collapsedCategories, id],
    });
  };

  return (
    <section aria-label="Links" className={`cat-grid${colClass}`}>
      {cats.map((c) => {
        const collapsed = layout.collapsedCategories.includes(c.id);
        return (
          <div key={c.id} className={`card cat${collapsed ? ' collapsed' : ''}`}>
            <div className="cat-head">
              <button className="cat-toggle" aria-expanded={!collapsed} onClick={() => toggleCollapse(c.id)}>
                {c.icon && <span aria-hidden>{c.icon}</span>}
                <h3>{c.title}</h3>
                <span className="faint" style={{ fontSize: 13 }}>
                  {c.links.length}
                </span>
                <span className="chev">
                  <ChevronIcon size={16} />
                </span>
              </button>
            </div>
            {!collapsed &&
              (layout.linkStyle === 'cards' ? (
                <div className="tiles">
                  {c.links.map((l) => (
                    <LinkTile key={l.id} link={l} favorite={prefs.favorites.includes(l.id)} onToggle={() => props.onToggleFavorite(l.id)} />
                  ))}
                </div>
              ) : (
                <ul className="link-list">
                  {c.links.map((l) => {
                    const fav = prefs.favorites.includes(l.id);
                    return (
                      <li className="link-row" key={l.id}>
                        <a href={l.url} target={l.openInNewTab ? '_blank' : undefined} rel={l.openInNewTab ? 'noopener noreferrer' : undefined}>
                          <LinkIcon icon={l.icon} url={l.url} title={l.title} />
                          <span className="link-text">
                            <div className="link-title">{l.title}</div>
                            {l.description && <div className="link-desc">{l.description}</div>}
                          </span>
                        </a>
                        <button className="icon-btn star" aria-pressed={fav} aria-label={fav ? `${l.title} aus Favoriten entfernen` : `${l.title} zu Favoriten`} onClick={() => props.onToggleFavorite(l.id)}>
                          <StarIcon size={15} filled={fav} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ))}
          </div>
        );
      })}
    </section>
  );
}

function CustomizePanel(props: {
  layout: UserLayout;
  prefs: UserPrefs;
  categories: Category[];
  allowPersonal: boolean;
  lockStatus: boolean;
  onPrefs: (p: UserPrefs) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const { prefs } = props;
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');

  const addLink = (e: React.FormEvent) => {
    e.preventDefault();
    let normalized = url.trim();
    if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`;
    try {
      new URL(normalized);
    } catch {
      setErr('Ungültige Adresse');
      return;
    }
    props.onPrefs({ ...prefs, personalLinks: [...prefs.personalLinks, { id: slugId(title), title: title.trim(), url: normalized }] });
    setTitle('');
    setUrl('');
    setErr('');
  };

  return (
    <Drawer
      title="Layout anpassen"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={props.onReset}>
            Auf Standard zurücksetzen
          </button>
          <button className="btn btn-primary" onClick={props.onClose}>
            Fertig
          </button>
        </>
      }
    >
      <LayoutEditor
        layout={props.layout}
        categories={props.categories}
        onChange={(l) => props.onPrefs({ ...prefs, layout: l })}
        lockStatus={props.lockStatus}
        hidePersonal={!props.allowPersonal}
      />

      {props.allowPersonal && (
        <div className="group">
          <h3>Eigene Links</h3>
          {prefs.personalLinks.length > 0 && (
            <ul className="order-list">
              {prefs.personalLinks.map((l) => (
                <li key={l.id}>
                  <div className="grow">
                    <div className="link-title">{l.title}</div>
                    <div className="link-desc">{l.url}</div>
                  </div>
                  <button
                    className="icon-btn"
                    aria-label={`${l.title} entfernen`}
                    onClick={() => props.onPrefs({ ...prefs, personalLinks: prefs.personalLinks.filter((x) => x.id !== l.id) })}
                  >
                    <CloseIcon size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={addLink} className="group">
            <input className="input" placeholder="Titel" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80} />
            <input className="input" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} required />
            {err && <div className="error-box">{err}</div>}
            <button className="btn" disabled={prefs.personalLinks.length >= 50}>
              <PlusIcon size={16} /> Link hinzufügen
            </button>
          </form>
        </div>
      )}
    </Drawer>
  );
}
