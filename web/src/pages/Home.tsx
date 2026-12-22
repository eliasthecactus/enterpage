import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LANGUAGES,
  personalLinkSchema,
  SEARCH_PROVIDERS,
  type Category,
  type HomeData,
  type LanguagePref,
  type Link,
  type PublicConfig,
  type PublicStatus,
  type SectionId,
  type UserLayout,
  type UserPrefs,
  type UserSearchChoice,
} from '../../../shared/schema';
import { api } from '../api';
import { ChevronIcon, CloseIcon, PlusIcon, SettingsIcon, StarIcon } from '../components/Icons';
import { LayoutEditor } from '../components/LayoutEditor';
import { CategoryIcon } from '../components/LibIcon';
import { LinkIcon } from '../components/LinkIcon';
import { Logo } from '../components/Logo';
import { Drawer } from '../components/Overlay';
import { Search, type SearchLink } from '../components/Search';
import { EasterEggs } from '../components/EasterEggs';
import { StatusCard } from '../components/StatusList';
import { fireEgg, roman, specialDay } from '../eggs';
import { LANGUAGE_NAMES, useI18n, useT } from '../i18n';
import { loadOfflineConfig, saveOfflineConfig } from '../offline';
import { clearPrefs, defaultPrefs, downloadBackup, loadPrefs, onPrefsChanged, readBackup, savePrefs } from '../prefs';
import { applyAccent, applyTheme, useIsDark } from '../theme';
import { effectiveLayout, formatDate, formatTime, greeting, orderedCategories, relativeDay, slugId } from '../util';

const STATUS_POLL_MS = 60_000;
/** While offline, try to reach the server more often. */
const RETRY_MS = 20_000;

const PROVIDER_NAMES = { google: 'Google', bing: 'Bing', duckduckgo: 'DuckDuckGo' } as const;

/** Only what changes, or a function that gets the current settings. */
type PrefsPatch = Partial<UserPrefs> | ((current: UserPrefs) => Partial<UserPrefs>);

/** All settings from a backup or the welcome screen: replaces everything, also what is not set there. */
const allPrefs = (p: UserPrefs): UserPrefs => ({ ...defaultPrefs(), layout: undefined, collapsed: undefined, ...p });

/** Choices offered to the person: the public engines, plus the organisation's own template if there is one. */
function searchChoices(config: PublicConfig): Exclude<UserSearchChoice, 'default'>[] {
  return ['google', 'bing', 'duckduckgo', ...(config.search.provider === 'custom' ? (['custom'] as const) : [])];
}

function searchTemplate(config: PublicConfig, choice: UserSearchChoice): string {
  if (choice === 'google' || choice === 'bing' || choice === 'duckduckgo') return SEARCH_PROVIDERS[choice];
  // "default", or "custom" (falls back to whatever the admin configured if the custom template is gone).
  return config.search.urlTemplate;
}

export function Home() {
  const { t, setPref: setLanguagePref } = useI18n();
  const [data, setData] = useState<HomeData | null>(null);
  const [status, setStatus] = useState<PublicStatus[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  // Set when the server can't be reached: the page then runs on the last saved config, without status messages.
  const [offlineSince, setOfflineSince] = useState<Date | null>(null);
  const offline = offlineSince !== null;
  const dataRef = useRef<HomeData | null>(null);
  // null = first visit: onboarding (if the admin enabled it), otherwise defaults until something is changed.
  const [storedPrefs, setStoredPrefs] = useState<UserPrefs | null>(loadPrefs);
  const [storageOk, setStorageOk] = useState(true);
  // Latest settings of this tab, for when the browser storage can't be used.
  const memory = useRef({ prefs: storedPrefs, saved: true });
  const [settingsOpen, setSettingsOpen] = useState(false);
  // /?q=…: the page is used as the browser's search engine (e.g. in networks without internet).
  const [urlQuery] = useState(() => new URLSearchParams(window.location.search).get('q')?.trim().slice(0, 200) ?? '');

  /** Loads config and status. Any failure (network, 5xx) counts as "server not reachable". */
  const loadHome = useCallback(async () => {
    try {
      const d = await api.get<HomeData>('/api/public/home');
      dataRef.current = d;
      setData(d);
      setStatus(d.status);
      setOfflineSince(null);
      saveOfflineConfig(d.config);
    } catch {
      if (dataRef.current) {
        setOfflineSince((s) => s ?? new Date());
        return;
      }
      const cached = loadOfflineConfig();
      if (!cached) {
        setLoadFailed(true);
        return;
      }
      dataRef.current = { config: cached.config, status: [] };
      setData(dataRef.current);
      setStatus([]);
      setOfflineSince(new Date());
    }
  }, []);

  useEffect(() => {
    void loadHome();
  }, [loadHome]);

  // Online: refresh the status every minute. Offline: retry the whole page data more often.
  // Pauses while the tab is hidden, and retries right away when the network comes back.
  useEffect(() => {
    if (!data) return;
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      if (offline) {
        void loadHome();
        return;
      }
      api
        .get<{ status: PublicStatus[] }>('/api/public/status')
        .then((r) => setStatus(r.status))
        .catch(() => setOfflineSince((s) => s ?? new Date()));
    };
    const id = window.setInterval(tick, offline ? RETRY_MS : STATUS_POLL_MS);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('online', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('online', tick);
    };
  }, [data, offline, loadHome]);

  const updatePrefs = useCallback(
    (patch: PrefsPatch) => {
      // Start from what is stored now, not from this tab's copy: another tab may have changed it.
      const current = (memory.current.saved && loadPrefs()) || memory.current.prefs || defaultPrefs();
      const next = { ...current, ...(typeof patch === 'function' ? patch(current) : patch) };
      const saved = savePrefs(next);
      memory.current = { prefs: next, saved };
      setStoredPrefs(next);
      setStorageOk(saved);
      setLanguagePref(next.language);
    },
    [setLanguagePref],
  );

  // Changes from other tabs show up here right away.
  useEffect(
    () =>
      onPrefsChanged(() => {
        const next = loadPrefs();
        memory.current = { prefs: next, saved: true };
        setStoredPrefs(next);
        setLanguagePref(next?.language ?? 'auto');
      }),
    [setLanguagePref],
  );

  const config = data?.config;
  const shownPrefs = useMemo(() => storedPrefs ?? defaultPrefs(), [storedPrefs]);
  const layout = useMemo(() => (config ? effectiveLayout(config, shownPrefs) : null), [config, shownPrefs]);
  const isDark = useIsDark(layout?.theme ?? 'system');

  useEffect(() => {
    if (!config) return;
    applyAccent(config.branding.accentColor);
    document.title = config.branding.pageTitle || config.branding.title || t.common.defaultPageTitle;
  }, [config, t]);

  useEffect(() => {
    if (layout) applyTheme(layout.theme);
  }, [layout?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loadFailed && !data) return <div className="center-screen">{t.home.loadFailed}</div>;
  if (!data || !config || !layout) return <div className="center-screen" aria-busy="true" />;

  // A search from the address bar should not end in the welcome screen.
  if (!storedPrefs && config.features.onboarding && !urlQuery) {
    return <Onboarding config={config} isDark={isDark} onDone={(p) => updatePrefs(allPrefs(p))} />;
  }
  const prefs = shownPrefs;

  const hasOutage = !offline && status.some((m) => m.severity === 'outage');
  const linkById = new Map(config.categories.flatMap((c) => c.links.map((l) => [l.id, l] as const)));
  const favorites = prefs.favorites.map((id) => linkById.get(id)).filter((l): l is Link => !!l);
  const visibleStatus = status.filter((m) => !(m.dismissible && m.severity !== 'outage' && prefs.dismissedStatus.includes(m.id)));
  const showGreeting = layout.showGreeting && config.branding.showGreeting && prefs.name.trim() !== '';
  const showClock = layout.showClock && config.branding.showClock;
  const eggs = config.features.easterEggs;

  const toggleFavorite = (id: string) =>
    updatePrefs((p) => {
      const others = p.favorites.filter((x) => x !== id);
      // Decided by what the person saw when clicking.
      return { favorites: prefs.favorites.includes(id) ? others : [...others, id] };
    });

  const toggleCollapse = (id: string) =>
    updatePrefs((p) => {
      const others = effectiveLayout(config, p).collapsedCategories.filter((x) => x !== id);
      return { collapsed: layout.collapsedCategories.includes(id) ? others : [...others, id].slice(-200) };
    });

  const searchLinks: SearchLink[] = [
    ...config.categories.flatMap((c) => c.links.map((l) => ({ ...l, category: c.title }))),
    ...(config.features.allowPersonalLinks ? prefs.personalLinks.map((l) => ({ ...l, category: t.home.personalLinks })) : []),
  ];
  const search = { ...config.search, urlTemplate: searchTemplate(config, prefs.search) };

  const renderSection = (id: SectionId) => {
    switch (id) {
      case 'status':
        // Unknown while offline: neither old messages nor "all systems operational".
        if (offline) return null;
        if (visibleStatus.length === 0) {
          // A dismissed problem is still a problem: then show nothing instead of "all systems operational".
          const problem = status.some((m) => m.severity !== 'info' && m.severity !== 'resolved');
          return config.features.showAllClear && !problem ? (
            <div className="all-clear" key={id}>
              <span className="dot" /> {t.home.allClear}
            </div>
          ) : null;
        }
        return (
          <section key={id} aria-label={t.home.statusRegion} className="status-list">
            {visibleStatus.map((m) => (
              <StatusCard
                key={m.id}
                m={m}
                onDismiss={
                  m.dismissible && m.severity !== 'outage'
                    ? () => updatePrefs((p) => ({ dismissedStatus: [...p.dismissedStatus.filter((x) => x !== m.id), m.id].slice(-200) }))
                    : undefined
                }
              />
            ))}
          </section>
        );
      case 'search':
        return config.search.enabled || urlQuery ? (
          <Search key={id} search={search} links={searchLinks} eggs={eggs} initialQuery={urlQuery} />
        ) : null;
      case 'favorites':
        if (favorites.length === 0) return null;
        return (
          <section key={id} aria-labelledby="fav-title">
            <h2 className="section-title" id="fav-title">
              <StarIcon size={14} filled /> {t.home.favorites}
            </h2>
            <div className="tiles tiles-standalone">
              {favorites.map((l) => (
                <LinkTile key={l.id} link={l} favorite onToggle={() => toggleFavorite(l.id)} />
              ))}
            </div>
          </section>
        );
      case 'links':
        return <LinksSection key={id} categories={config.categories} layout={layout} prefs={prefs} onToggleFavorite={toggleFavorite} onToggleCollapse={toggleCollapse} />;
      case 'personal':
        if (!config.features.allowPersonalLinks) return null;
        return (
          <section key={id} aria-labelledby="personal-title">
            <h2 className="section-title" id="personal-title">
              {t.home.personalLinks}
            </h2>
            {prefs.personalLinks.length === 0 ? (
              <button className="empty-hint btn-ghost" style={{ width: '100%', cursor: 'pointer' }} onClick={() => setSettingsOpen(true)}>
                {t.home.personalHint}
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

  const sectionsToShow = layout.sections.filter(
    (s) => s.visible || (s.id === 'status' && hasOutage) || (s.id === 'search' && urlQuery !== ''),
  );

  return (
    <div className={`shell density-${layout.density}`}>
      <header className="topbar">
        <Brand config={config} isDark={isDark} />
        <div className="topbar-actions">
          <button className="btn btn-ghost" onClick={() => setSettingsOpen(true)}>
            <SettingsIcon /> <span className="hide-sm">{t.home.settingsButton}</span>
          </button>
        </div>
      </header>

      {(showGreeting || showClock) && <Hero name={prefs.name.trim()} showGreeting={showGreeting} showClock={showClock} eggs={eggs} />}

      {offlineSince && (
        <div className="offline-box" role="status">
          <span className="status-icon" aria-hidden>
            ⚠️
          </span>
          <div>
            <strong>{t.home.offline}</strong>
            <div className="muted">{t.home.offlineHint(relativeDay(offlineSince, t))}</div>
          </div>
        </div>
      )}

      {!storageOk && (
        <div className="error-box" role="alert" style={{ margin: '12px 0' }}>
          {t.settings.storageBlocked}
        </div>
      )}

      <div className="sections" style={{ marginTop: 24 }}>
        {sectionsToShow.map((s) => renderSection(s.id))}
      </div>

      {config.branding.footerText && <footer className="footer">{config.branding.footerText}</footer>}

      {eggs && <EasterEggs hasOutage={hasOutage} isDark={isDark} />}

      {settingsOpen && (
        <SettingsPanel
          config={config}
          layout={layout}
          prefs={prefs}
          lockStatus={hasOutage}
          onPrefs={updatePrefs}
          onResetAll={() => {
            clearPrefs();
            memory.current = { prefs: null, saved: true };
            setLanguagePref('auto');
            setSettingsOpen(false);
            setStoredPrefs(null);
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}

function Brand({ config, isDark }: { config: PublicConfig; isDark: boolean }) {
  const t = useT();
  const b = config.branding;
  return (
    <a className="brand" href="/" aria-label={b.title || b.pageTitle || t.common.defaultPageTitle}>
      <Logo hasLight={b.hasLogoLight} hasDark={b.hasLogoDark} dark={isDark} version={config.revision} alt="" />
      {(b.title || b.subtitle) && (
        <div style={{ minWidth: 0 }}>
          {b.title && <div className="brand-title">{b.title}</div>}
          {b.subtitle && <div className="brand-sub">{b.subtitle}</div>}
        </div>
      )}
    </a>
  );
}

function Hero({ name, showGreeting, showClock, eggs }: { name: string; showGreeting: boolean; showClock: boolean; eggs: boolean }) {
  const t = useT();
  const [now, setNow] = useState(new Date());
  // Easter egg: five quick clicks on the clock switch it to Roman numerals for a while.
  const [romanUntil, setRomanUntil] = useState(0);
  const clicks = useRef<number[]>([]);
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const onClockClick = () => {
    if (!eggs) return;
    const ts = Date.now();
    clicks.current = [...clicks.current.filter((c) => ts - c < 2000), ts];
    if (clicks.current.length < 5) return;
    clicks.current = [];
    setRomanUntil(ts + 30_000);
    setNow(new Date());
    fireEgg('roman');
  };

  const day = eggs ? specialDay(now) : null;
  const time =
    romanUntil > now.getTime() ? t.time.clock(roman(now.getHours()), roman(now.getMinutes())) : formatTime(now, t);
  const leet = eggs && now.getHours() === 13 && now.getMinutes() === 37 ? ' 😎' : '';

  return (
    <div className="hero">
      {showGreeting && <h1>{t.greeting.hello(day ? t.eggs.days[day] : greeting(t, now), name)}</h1>}
      {showClock && (
        <div className="clock" onClick={onClockClick}>
          {t.time.heroLine(t.time.weekdays[now.getDay()], formatDate(now), time)}
          {leet}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- shared form controls

function LanguageSelect({ value, onChange }: { value: LanguagePref; onChange: (v: LanguagePref) => void }) {
  const { t, browserLang } = useI18n();
  return (
    <label className="field">
      <span>{t.language.label}</span>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value as LanguagePref)}>
        <option value="auto">{t.language.auto(LANGUAGE_NAMES[browserLang])}</option>
        {LANGUAGES.map((l) => (
          <option key={l} value={l} lang={l}>
            {LANGUAGE_NAMES[l]}
          </option>
        ))}
      </select>
    </label>
  );
}

function SearchChoice({ config, value, onChange }: { config: PublicConfig; value: UserSearchChoice; onChange: (v: UserSearchChoice) => void }) {
  const t = useT();
  const choices = searchChoices(config);
  // "default" shows as the engine the admin picked.
  const shown = value === 'default' || !choices.some((c) => c === value) ? config.search.provider : value;
  return (
    <fieldset className="field choice-list">
      <legend>{t.settings.search}</legend>
      {choices.map((c) => (
        <label key={c} className="check">
          <input type="radio" name="search-engine" value={c} checked={shown === c} onChange={() => onChange(c)} />
          {c === 'custom' ? t.settings.searchOrg : PROVIDER_NAMES[c]}
        </label>
      ))}
    </fieldset>
  );
}

function NameField({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const t = useT();
  return (
    <label className="field">
      <span>{t.settings.name}</span>
      <input
        className="input"
        value={value}
        maxLength={60}
        autoComplete="given-name"
        placeholder={t.settings.namePlaceholder}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
      />
      <small>{t.settings.nameHint}</small>
    </label>
  );
}

function ImportButton({ label, onPrefs, onError }: { label: string; onPrefs: (p: UserPrefs) => void; onError: () => void }) {
  return (
    <label className="btn btn-ghost">
      {label}
      <input
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) readBackup(file).then(onPrefs, onError);
        }}
      />
    </label>
  );
}

// ---------------------------------------------------------------- onboarding

function Onboarding({ config, isDark, onDone }: { config: PublicConfig; isDark: boolean; onDone: (p: UserPrefs) => void }) {
  const { t, pref, setPref } = useI18n();
  const [name, setName] = useState('');
  const [search, setSearch] = useState<UserSearchChoice>(config.search.provider);
  const [importError, setImportError] = useState(false);
  const b = config.branding;

  return (
    <main className="login-wrap">
      <form
        className="card login-card onboarding"
        onSubmit={(e) => {
          e.preventDefault();
          onDone({ ...defaultPrefs(), name: name.trim(), language: pref, search });
        }}
      >
        <header>
          <Logo hasLight={b.hasLogoLight} hasDark={b.hasLogoDark} dark={isDark} version={config.revision} alt="" />
          <h1>{t.onboarding.title}</h1>
          <div className="muted">{t.onboarding.intro}</div>
        </header>

        {/* Switches the page language right away. */}
        <LanguageSelect value={pref} onChange={setPref} />
        <NameField value={name} onChange={setName} autoFocus />
        {config.search.enabled && <SearchChoice config={config} value={search} onChange={setSearch} />}

        <button className="btn btn-primary ms-btn" type="submit">
          {t.onboarding.start}
        </button>
        <ImportButton label={t.onboarding.restore} onPrefs={onDone} onError={() => setImportError(true)} />
        {importError && (
          <div className="error-box" role="alert">
            {t.settings.importInvalid}
          </div>
        )}
      </form>
    </main>
  );
}

// ---------------------------------------------------------------- links

function LinkTile({ link, favorite, onToggle }: { link: Link; favorite: boolean; onToggle: () => void }) {
  const t = useT();
  return (
    <div className="tile">
      <a href={link.url} target={link.openInNewTab ? '_blank' : undefined} rel={link.openInNewTab ? 'noopener noreferrer' : undefined} title={link.description || link.title}>
        <LinkIcon icon={link.icon} url={link.url} title={link.title} big />
        <span className="link-title">{link.title}</span>
      </a>
      <button className="icon-btn star" aria-pressed={favorite} aria-label={favorite ? t.home.removeFavorite(link.title) : t.home.addFavorite(link.title)} onClick={onToggle}>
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
  onToggleCollapse: (id: string) => void;
}) {
  const t = useT();
  const { layout, prefs } = props;
  const cats = orderedCategories(props.categories, layout).filter((c) => !layout.hiddenCategories.includes(c.id) && c.links.length > 0);
  if (cats.length === 0) return null;
  const colClass = layout.columns === 'auto' ? '' : ` cols-${layout.columns}`;

  return (
    <section aria-label={t.home.linksRegion} className={`cat-grid${colClass}`}>
      {cats.map((c) => {
        const collapsed = layout.collapsedCategories.includes(c.id);
        return (
          <div key={c.id} className={`card cat${collapsed ? ' collapsed' : ''}`}>
            <div className="cat-head">
              <button className="cat-toggle" aria-expanded={!collapsed} onClick={() => props.onToggleCollapse(c.id)}>
                <CategoryIcon icon={c.icon} />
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
                        <button className="icon-btn star" aria-pressed={fav} aria-label={fav ? t.home.removeFavorite(l.title) : t.home.addFavorite(l.title)} onClick={() => props.onToggleFavorite(l.id)}>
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

// ---------------------------------------------------------------- settings

function SettingsPanel(props: {
  config: PublicConfig;
  layout: UserLayout;
  prefs: UserPrefs;
  lockStatus: boolean;
  onPrefs: (patch: PrefsPatch) => void;
  onResetAll: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const { prefs, config } = props;
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');
  const [backupMsg, setBackupMsg] = useState<'imported' | 'invalid' | null>(null);

  const addLink = (e: React.FormEvent) => {
    e.preventDefault();
    let normalized = url.trim();
    if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`;
    try {
      new URL(normalized);
    } catch {
      setErr(t.settings.invalidUrl);
      return;
    }
    // Same rules as when reading the settings again, so nothing unreadable is ever saved.
    const link = personalLinkSchema.safeParse({ id: slugId(title), title, url: normalized });
    if (!link.success) {
      setErr(link.error.issues.some((i) => i.path[0] === 'url') ? t.settings.invalidUrl : t.errors.invalid);
      return;
    }
    props.onPrefs((p) => ({ personalLinks: [...p.personalLinks, link.data].slice(0, 50) }));
    setTitle('');
    setUrl('');
    setErr('');
  };

  return (
    <Drawer
      title={t.settings.title}
      onClose={props.onClose}
      footer={
        <button className="btn btn-primary" onClick={props.onClose}>
          {t.settings.done}
        </button>
      }
    >
      <div className="group">
        <h3>{t.settings.personal}</h3>
        <NameField value={prefs.name} onChange={(name) => props.onPrefs({ name })} />
        <LanguageSelect value={prefs.language} onChange={(language) => props.onPrefs({ language })} />
        {config.search.enabled && <SearchChoice config={config} value={prefs.search} onChange={(search) => props.onPrefs({ search })} />}
      </div>

      {config.features.allowCustomLayout && (
        <>
          <LayoutEditor
            layout={props.layout}
            categories={config.categories}
            onChange={(l) => props.onPrefs({ layout: l })}
            lockStatus={props.lockStatus}
            hidePersonal={!config.features.allowPersonalLinks}
          />
          <div>
            <button className="btn btn-sm btn-ghost" onClick={() => props.onPrefs({ layout: undefined, collapsed: undefined })}>
              {t.settings.resetLayout}
            </button>
          </div>
        </>
      )}

      {config.features.allowPersonalLinks && (
        <div className="group">
          <h3>{t.home.personalLinks}</h3>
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
                    aria-label={t.settings.removeLink(l.title)}
                    onClick={() => props.onPrefs((p) => ({ personalLinks: p.personalLinks.filter((x) => x.id !== l.id) }))}
                  >
                    <CloseIcon size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={addLink} className="group">
            <input className="input" placeholder={t.common.title} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80} />
            <input className="input" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} required />
            {err && <div className="error-box">{err}</div>}
            <button className="btn" disabled={prefs.personalLinks.length >= 50}>
              <PlusIcon size={16} /> {t.settings.addLink}
            </button>
          </form>
        </div>
      )}

      <div className="group">
        <h3>{t.settings.backup}</h3>
        <small className="muted">{t.settings.backupHint}</small>
        <div className="toolbar">
          <button className="btn" onClick={() => downloadBackup(prefs)}>
            {t.settings.export}
          </button>
          <ImportButton
            label={t.settings.import}
            onPrefs={(p) => {
              props.onPrefs(allPrefs(p));
              setBackupMsg('imported');
            }}
            onError={() => setBackupMsg('invalid')}
          />
        </div>
        {backupMsg === 'imported' && <div className="ok-box">{t.settings.imported}</div>}
        {backupMsg === 'invalid' && <div className="error-box">{t.settings.importInvalid}</div>}
        <div>
          <button
            className="btn btn-sm btn-danger"
            onClick={() => {
              if (confirm(t.settings.resetAllConfirm)) props.onResetAll();
            }}
          >
            {t.settings.resetAll}
          </button>
        </div>
      </div>
    </Drawer>
  );
}
