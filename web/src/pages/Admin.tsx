import { useEffect, useMemo, useState } from 'react';
import {
  SEARCH_PROVIDERS,
  SEVERITIES,
  type Bootstrap,
  type Category,
  type Link,
  type SiteConfig,
  type StatusInput,
  type StatusMessage,
} from '../../../shared/schema';
import { api, ApiError } from '../api';
import { EditIcon, HomeIcon, PlusIcon, TrashIcon, UpIcon, DownIcon } from '../components/Icons';
import { LayoutEditor } from '../components/LayoutEditor';
import { LinkIcon } from '../components/LinkIcon';
import { Modal } from '../components/Overlay';
import { SEVERITY_LABELS, StatusCard } from '../components/StatusList';
import { navigate } from '../router';
import { applyAccent, applyTheme } from '../theme';
import { formatDateTime, fromLocalInput, moveItem, slugId, toLocalInput } from '../util';

type Tab = 'branding' | 'search' | 'links' | 'status' | 'defaults' | 'backup';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'branding', label: 'Branding', icon: '🎨' },
  { id: 'search', label: 'Suche', icon: '🔎' },
  { id: 'links', label: 'Links', icon: '🔗' },
  { id: 'status', label: 'Statusmeldungen', icon: '📣' },
  { id: 'defaults', label: 'Layout und Funktionen', icon: '🧩' },
  { id: 'backup', label: 'Import und Export', icon: '💾' },
];

export function Admin({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [saved, setSaved] = useState<SiteConfig | null>(null);
  const [draft, setDraft] = useState<SiteConfig | null>(null);
  const [tab, setTab] = useState<Tab>(() => (window.location.hash.slice(1) as Tab) || 'branding');
  const [forbidden, setForbidden] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Apply the user's theme on direct load of /admin.
    api
      .get<Bootstrap>('/api/bootstrap')
      .then((b) => applyTheme(b.prefs.layout?.theme ?? b.config.defaultLayout.theme))
      .catch(() => undefined);
    api
      .get<{ config: SiteConfig }>('/api/admin/config')
      .then(({ config }) => {
        setSaved(config);
        setDraft(config);
        applyAccent(config.branding.accentColor);
        document.title = `Administration · ${config.branding.title}`;
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else if (err instanceof ApiError && err.status === 403) setForbidden(true);
        else setMsg({ kind: 'error', text: (err as Error).message });
      });
  }, [onUnauthorized]);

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

  if (forbidden) {
    return (
      <div className="shell center-screen">
        <div className="group" style={{ justifyItems: 'center' }}>
          <p>Für die Administration fehlt dir die Berechtigung.</p>
          <a className="btn" href="/">Zur Startseite</a>
        </div>
      </div>
    );
  }
  if (!draft || !saved) return <div className="center-screen">{msg?.text}</div>;

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { config } = await api.put<{ config: SiteConfig }>('/api/admin/config', draft);
      setSaved(config);
      setDraft(config);
      setMsg({ kind: 'ok', text: 'Gespeichert. Die Änderungen sind sofort für alle sichtbar.' });
    } catch (err) {
      setMsg({
        kind: 'error',
        text:
          err instanceof ApiError && err.status === 409
            ? 'Jemand anderes hat die Konfiguration inzwischen geändert. Bitte Seite neu laden (deine Änderungen gehen dabei verloren).'
            : (err as Error).message,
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
  const configTab = tab !== 'status' && tab !== 'backup';

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div>
            <div className="brand-title">Administration</div>
            <div className="brand-sub">{saved.branding.title}</div>
          </div>
        </div>
        <div className="topbar-actions">
          <button
            className="btn"
            onClick={() => {
              if (!dirty || confirm('Ungespeicherte Änderungen verwerfen?')) navigate('/');
            }}
          >
            <HomeIcon size={16} /> Zur Startseite
          </button>
        </div>
      </header>

      <div className="admin">
        <nav className="admin-nav" aria-label="Bereiche">
          {TABS.map((t) => (
            <button
              key={t.id}
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={() => {
                setTab(t.id);
                setMsg(null);
                history.replaceState(null, '', `#${t.id}`);
              }}
            >
              <span aria-hidden>{t.icon}</span> {t.label}
            </button>
          ))}
        </nav>

        <div>
          {msg && !configTab && <div className={msg.kind === 'ok' ? 'ok-box' : 'error-box'} style={{ marginBottom: 14 }}>{msg.text}</div>}
          {tab === 'branding' && <BrandingTab config={draft} update={update} onServerConfig={onServerConfig} />}
          {tab === 'search' && <SearchTab config={draft} update={update} />}
          {tab === 'links' && <LinksTab config={draft} update={update} />}
          {tab === 'status' && <StatusTab />}
          {tab === 'defaults' && <DefaultsTab config={draft} update={update} />}
          {tab === 'backup' && <BackupTab dirty={dirty} onImported={(c) => { setSaved(c); setDraft(c); setMsg({ kind: 'ok', text: 'Import abgeschlossen.' }); }} />}

          {configTab && (
            <div className="savebar">
              <div className="grow">
                {msg ? (
                  <span style={{ color: msg.kind === 'ok' ? 'var(--sev-resolved)' : 'var(--sev-outage)' }}>{msg.text}</span>
                ) : dirty ? (
                  <strong>Ungespeicherte Änderungen</strong>
                ) : (
                  <span className="muted">
                    {saved.updatedAt ? `Zuletzt gespeichert ${formatDateTime(new Date(saved.updatedAt))}${saved.updatedBy ? ` von ${saved.updatedBy}` : ''}` : 'Noch keine Änderungen'}
                  </span>
                )}
              </div>
              <button className="btn" disabled={!dirty || busy} onClick={() => { setDraft(saved); setMsg(null); }}>
                Verwerfen
              </button>
              <button className="btn btn-primary" disabled={!dirty || busy} onClick={save}>
                {busy ? 'Speichern …' : 'Speichern'}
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
  const b = config.branding;
  const set = <K extends keyof SiteConfig['branding']>(k: K, v: SiteConfig['branding'][K]) =>
    update((c) => ({ ...c, branding: { ...c.branding, [k]: v } }));

  return (
    <section className="card panel">
      <header>
        <h2>Branding</h2>
        <p>Titel, Logo und Farben der Startseite.</p>
      </header>
      <div className="form-grid">
        <label className="field">
          <span>Titel</span>
          <input className="input" value={b.title} maxLength={80} onChange={(e) => set('title', e.target.value)} />
        </label>
        <label className="field">
          <span>Browser-Tab-Titel</span>
          <input className="input" value={b.pageTitle} maxLength={80} onChange={(e) => set('pageTitle', e.target.value)} />
        </label>
        <label className="field full">
          <span>Untertitel</span>
          <input className="input" value={b.subtitle} maxLength={160} onChange={(e) => set('subtitle', e.target.value)} />
        </label>
        <label className="field">
          <span>Akzentfarbe</span>
          <div className="color-row">
            <input type="color" value={b.accentColor} onChange={(e) => set('accentColor', e.target.value)} aria-label="Farbwähler" />
            <input
              className="input"
              value={b.accentColor}
              maxLength={7}
              onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && set('accentColor', e.target.value)}
            />
          </div>
        </label>
        <div className="field">
          <span>Kopfbereich</span>
          <label className="check">
            <input type="checkbox" checked={b.showGreeting} onChange={(e) => set('showGreeting', e.target.checked)} /> Begrüssung erlauben
          </label>
          <label className="check">
            <input type="checkbox" checked={b.showClock} onChange={(e) => set('showClock', e.target.checked)} /> Datum und Uhrzeit erlauben
          </label>
        </div>
        <LogoSlot variant="light" has={b.hasLogoLight} version={config.revision} onServerConfig={onServerConfig} />
        <LogoSlot variant="dark" has={b.hasLogoDark} version={config.revision} onServerConfig={onServerConfig} />
        <label className="field full">
          <span>Fusszeile</span>
          <textarea className="textarea" value={b.footerText} maxLength={300} onChange={(e) => set('footerText', e.target.value)} placeholder="z. B. IT-Support: intern 1234" />
        </label>
      </div>
    </section>
  );
}

function LogoSlot({ variant, has, version, onServerConfig }: { variant: 'light' | 'dark'; has: boolean; version: number; onServerConfig: (c: SiteConfig) => void }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const name = `logo-${variant}`;

  const upload = async (file: File) => {
    setErr('');
    if (file.size > 512 * 1024) {
      setErr('Datei ist grösser als 512 KB');
      return;
    }
    setBusy(true);
    try {
      const { config } = await api.put<{ config: SiteConfig }>(`/api/admin/assets/${name}`, file, file.type || 'image/png');
      onServerConfig(config);
    } catch (e) {
      setErr((e as Error).message);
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
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="logo-slot">
      <strong>{variant === 'light' ? 'Logo für hellen Modus' : 'Logo für dunklen Modus'}</strong>
      <div className={`logo-preview ${variant}`}>
        {has ? <img src={`/api/public/assets/${name}?v=${version}`} alt="" /> : <span style={{ fontSize: 13 }}>Kein Logo</span>}
      </div>
      <div className="toolbar">
        <label className="btn btn-sm">
          {has ? 'Ersetzen' : 'Hochladen'}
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
            Entfernen
          </button>
        )}
      </div>
      <small className="faint">PNG, JPG, WebP oder SVG, max. 512 KB. {variant === 'dark' ? 'Ohne dunkles Logo wird das helle verwendet.' : ''}</small>
      {err && <div className="error-box">{err}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- Search

function SearchTab({ config, update }: TabProps) {
  const s = config.search;
  const set = (patch: Partial<SiteConfig['search']>) => update((c) => ({ ...c, search: { ...c.search, ...patch } }));
  return (
    <section className="card panel">
      <header>
        <h2>Suche</h2>
        <p>Die Suche läuft direkt im Browser. Der Server sieht die Suchbegriffe nicht.</p>
      </header>
      <div className="form-grid">
        <label className="check full">
          <input type="checkbox" checked={s.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Suchfeld anzeigen
        </label>
        <label className="field">
          <span>Anbieter</span>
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
            <option value="custom">Eigene URL-Vorlage</option>
          </select>
        </label>
        <label className="field">
          <span>URL-Vorlage</span>
          <input className="input" value={s.urlTemplate} disabled={s.provider !== 'custom'} onChange={(e) => set({ urlTemplate: e.target.value })} />
          <small>{'{query}'} wird durch den Suchbegriff ersetzt.</small>
        </label>
        <label className="field full">
          <span>Platzhalter</span>
          <input className="input" value={s.placeholder} maxLength={120} onChange={(e) => set({ placeholder: e.target.value })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={s.openInNewTab} onChange={(e) => set({ openInNewTab: e.target.checked })} /> Suchergebnisse in neuem Tab öffnen
        </label>
        <label className="check">
          <input type="checkbox" checked={s.suggestLinks} onChange={(e) => set({ suggestLinks: e.target.checked })} /> Passende interne Links vorschlagen
        </label>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Links

function LinksTab({ config, update }: TabProps) {
  const [editing, setEditing] = useState<{ catId: string; link: Link | null } | null>(null);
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

  return (
    <section className="card panel">
      <header>
        <h2>Links</h2>
        <p>Kategorien und Links, die alle Mitarbeitenden sehen. Die Reihenfolge hier ist der Standard.</p>
      </header>

      {cats.map((c, ci) => (
        <div className="admin-cat" key={c.id}>
          <div className="admin-cat-head">
            <input className="input icon-input" value={c.icon} maxLength={16} placeholder="🙂" aria-label="Icon der Kategorie" onChange={(e) => patchCat(c.id, { icon: e.target.value })} />
            <input className="input" value={c.title} maxLength={80} aria-label="Titel der Kategorie" onChange={(e) => patchCat(c.id, { title: e.target.value })} />
            <span className="grow" style={{ flex: 1 }} />
            <div className="row-actions">
              <button className="icon-btn" disabled={ci === 0} onClick={() => setCats((cs) => moveItem(cs, ci, -1))} aria-label="Kategorie nach oben">
                <UpIcon size={16} />
              </button>
              <button className="icon-btn" disabled={ci === cats.length - 1} onClick={() => setCats((cs) => moveItem(cs, ci, 1))} aria-label="Kategorie nach unten">
                <DownIcon size={16} />
              </button>
              <button
                className="icon-btn btn-danger"
                aria-label="Kategorie löschen"
                onClick={() => {
                  if (c.links.length === 0 || confirm(`Kategorie "${c.title}" mit ${c.links.length} Links löschen?`)) {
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
              <li key={l.id}>
                <LinkIcon icon={l.icon} url={l.url} title={l.title} />
                <div className="grow">
                  <div className="link-title">{l.title}</div>
                  <div className="url">{l.url}</div>
                </div>
                <div className="row-actions">
                  <button className="icon-btn" disabled={li === 0} onClick={() => patchCat(c.id, { links: moveItem(c.links, li, -1) })} aria-label="Nach oben">
                    <UpIcon size={16} />
                  </button>
                  <button className="icon-btn" disabled={li === c.links.length - 1} onClick={() => patchCat(c.id, { links: moveItem(c.links, li, 1) })} aria-label="Nach unten">
                    <DownIcon size={16} />
                  </button>
                  <button className="icon-btn" onClick={() => setEditing({ catId: c.id, link: l })} aria-label={`${l.title} bearbeiten`}>
                    <EditIcon size={16} />
                  </button>
                  <button className="icon-btn btn-danger" onClick={() => patchCat(c.id, { links: c.links.filter((x) => x.id !== l.id) })} aria-label={`${l.title} löschen`}>
                    <TrashIcon size={16} />
                  </button>
                </div>
              </li>
            ))}
            <li>
              <button className="btn btn-sm btn-ghost" onClick={() => setEditing({ catId: c.id, link: null })}>
                <PlusIcon size={15} /> Link hinzufügen
              </button>
            </li>
          </ul>
        </div>
      ))}

      <div>
        <button className="btn" onClick={() => setCats((cs) => [...cs, { id: slugId('kategorie'), title: 'Neue Kategorie', icon: '', links: [] }])}>
          <PlusIcon size={16} /> Kategorie hinzufügen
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
    </section>
  );
}

function LinkForm(props: { categories: Category[]; catId: string; link: Link | null; onCancel: () => void; onSave: (catId: string, link: Link) => void }) {
  const [catId, setCatId] = useState(props.catId);
  const [l, setL] = useState<Link>(
    props.link ?? { id: '', title: '', url: 'https://', description: '', icon: '', keywords: [], openInNewTab: false },
  );
  const [keywords, setKeywords] = useState(l.keywords.join(', '));
  const [err, setErr] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const u = new URL(l.url.trim());
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
    } catch {
      setErr('Bitte eine gültige http- oder https-Adresse eingeben.');
      return;
    }
    props.onSave(catId, {
      ...l,
      id: l.id || slugId(l.title),
      title: l.title.trim(),
      url: l.url.trim(),
      keywords: keywords.split(',').map((k) => k.trim()).filter(Boolean).slice(0, 20),
    });
  };

  return (
    <Modal
      title={props.link ? 'Link bearbeiten' : 'Neuer Link'}
      onClose={props.onCancel}
      footer={
        <>
          <button className="btn" onClick={props.onCancel}>Abbrechen</button>
          <button className="btn btn-primary" type="submit" form="link-form">Übernehmen</button>
        </>
      }
    >
      <form id="link-form" onSubmit={submit} className="group">
        <label className="field">
          <span>Titel</span>
          <input className="input" value={l.title} maxLength={80} required autoFocus onChange={(e) => setL({ ...l, title: e.target.value })} />
        </label>
        <label className="field">
          <span>Adresse (URL)</span>
          <input className="input" value={l.url} required onChange={(e) => setL({ ...l, url: e.target.value })} />
        </label>
        <label className="field">
          <span>Beschreibung</span>
          <input className="input" value={l.description} maxLength={200} onChange={(e) => setL({ ...l, description: e.target.value })} />
        </label>
        <div className="form-grid">
          <label className="field">
            <span>Icon</span>
            <input className="input" value={l.icon} maxLength={500} placeholder="Emoji oder https://…/icon.png" onChange={(e) => setL({ ...l, icon: e.target.value })} />
            <small>Leer lassen für das Favicon der Seite.</small>
          </label>
          <label className="field">
            <span>Kategorie</span>
            <select className="select" value={catId} onChange={(e) => setCatId(e.target.value)}>
              {props.categories.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          <span>Stichworte für die Suche</span>
          <input className="input" value={keywords} placeholder="z. B. ferien, spesen" onChange={(e) => setKeywords(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={l.openInNewTab} onChange={(e) => setL({ ...l, openInNewTab: e.target.checked })} /> In neuem Tab öffnen
        </label>
        {err && <div className="error-box">{err}</div>}
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Status

function statusState(m: StatusMessage, now = Date.now()) {
  if (m.startsAt && Date.parse(m.startsAt) > now) return { cls: 'state-planned', label: 'Geplant' };
  if (m.endsAt && Date.parse(m.endsAt) <= now) return { cls: 'state-ended', label: 'Beendet' };
  return { cls: 'state-active', label: 'Aktiv' };
}

function StatusTab() {
  const [list, setList] = useState<StatusMessage[] | null>(null);
  const [editing, setEditing] = useState<StatusMessage | 'new' | null>(null);
  const [err, setErr] = useState('');

  const load = () =>
    api
      .get<{ status: StatusMessage[] }>('/api/admin/status')
      .then((r) => setList(r.status))
      .catch((e) => setErr((e as Error).message));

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
      setErr((e as Error).message);
    }
  };

  const markResolved = async (m: StatusMessage) => {
    try {
      const end = new Date(Date.now() + 4 * 3600 * 1000).toISOString();
      await api.put(`/api/admin/status/${m.id}`, { ...toInput(m), severity: 'resolved', dismissible: true, endsAt: end });
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const remove = async (m: StatusMessage) => {
    if (!confirm(`Meldung "${m.title}" endgültig löschen?`)) return;
    try {
      await api.del(`/api/admin/status/${m.id}`);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <section className="card panel">
      <header>
        <h2>Statusmeldungen</h2>
        <p>Änderungen wirken sofort. Die Startseite holt Meldungen jede Minute neu.</p>
      </header>
      <div className="toolbar">
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <PlusIcon size={16} /> Neue Meldung
        </button>
      </div>
      {err && <div className="error-box">{err}</div>}
      {list && list.length === 0 && <div className="empty-hint">Noch keine Meldungen erfasst.</div>}
      {list && list.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Meldung</th>
                <th>Zeitraum</th>
                <th>Status</th>
                <th aria-label="Aktionen" />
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
                        {SEVERITY_LABELS[m.severity]}
                        {m.service ? ` · ${m.service}` : ''} · erfasst von {m.createdBy}
                      </div>
                    </td>
                    <td className="muted" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                      {m.startsAt ? formatDateTime(new Date(m.startsAt)) : 'sofort'}
                      <br />
                      {m.endsAt ? `bis ${formatDateTime(new Date(m.endsAt))}` : 'ohne Ende'}
                    </td>
                    <td>
                      <span className={`state ${st.cls}`}>{st.label}</span>
                    </td>
                    <td>
                      <div className="row-actions" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        {st.label === 'Aktiv' && m.severity !== 'resolved' && (
                          <button className="btn btn-sm" onClick={() => markResolved(m)} title="Als behoben anzeigen, verschwindet nach 4 Stunden">
                            Behoben
                          </button>
                        )}
                        {st.label !== 'Beendet' && (
                          <button className="btn btn-sm" onClick={() => endNow(m)}>
                            Beenden
                          </button>
                        )}
                        <button className="icon-btn" onClick={() => setEditing(m)} aria-label="Bearbeiten">
                          <EditIcon size={16} />
                        </button>
                        <button className="icon-btn btn-danger" onClick={() => remove(m)} aria-label="Löschen">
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
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      if (initial) await api.put(`/api/admin/status/${initial.id}`, s);
      else await api.post('/api/admin/status', s);
      onSaved();
    } catch (e2) {
      setErr((e2 as Error).message);
      setBusy(false);
    }
  };

  const preview: StatusMessage = {
    ...s,
    title: s.title || 'Titel der Meldung',
    id: 'preview',
    createdAt: initial?.createdAt ?? new Date().toISOString(),
    createdBy: '',
    updatedAt: '',
    updatedBy: '',
  };

  return (
    <Modal
      title={initial ? 'Meldung bearbeiten' : 'Neue Meldung'}
      onClose={onCancel}
      footer={
        <>
          <button className="btn" onClick={onCancel}>Abbrechen</button>
          <button className="btn btn-primary" type="submit" form="status-form" disabled={busy}>
            {initial ? 'Speichern' : 'Veröffentlichen'}
          </button>
        </>
      }
    >
      <form id="status-form" onSubmit={submit} className="group">
        <div className="form-grid">
          <label className="field">
            <span>Schweregrad</span>
            <select className="select" value={s.severity} onChange={(e) => setS({ ...s, severity: e.target.value as StatusInput['severity'] })}>
              {SEVERITIES.map((v) => (
                <option key={v} value={v}>{SEVERITY_LABELS[v]}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Betroffener Dienst</span>
            <input className="input" value={s.service} maxLength={80} placeholder="z. B. ERP" onChange={(e) => setS({ ...s, service: e.target.value })} />
          </label>
        </div>
        <label className="field">
          <span>Titel</span>
          <input className="input" value={s.title} maxLength={120} required autoFocus onChange={(e) => setS({ ...s, title: e.target.value })} />
        </label>
        <label className="field">
          <span>Text</span>
          <textarea className="textarea" value={s.body} maxLength={2000} onChange={(e) => setS({ ...s, body: e.target.value })} placeholder="Was ist betroffen, was sollen Mitarbeitende tun, wann gibt es ein Update?" />
          <small>Reiner Text. Links (https://…) werden automatisch klickbar.</small>
        </label>
        <div className="form-grid">
          <label className="field">
            <span>Beginn</span>
            <input className="input" type="datetime-local" value={toLocalInput(s.startsAt)} onChange={(e) => setS({ ...s, startsAt: fromLocalInput(e.target.value) })} />
            <small>Leer: sofort sichtbar</small>
          </label>
          <label className="field">
            <span>Ende</span>
            <input className="input" type="datetime-local" value={toLocalInput(s.endsAt)} onChange={(e) => setS({ ...s, endsAt: fromLocalInput(e.target.value) })} />
            <small>Leer: bis manuell beendet</small>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.pinned} onChange={(e) => setS({ ...s, pinned: e.target.checked })} /> Oben anheften
        </label>
        <label className="check">
          <input type="checkbox" checked={s.severity !== 'outage' && s.dismissible} disabled={s.severity === 'outage'} onChange={(e) => setS({ ...s, dismissible: e.target.checked })} />
          <span>
            Mitarbeitende dürfen die Meldung ausblenden{' '}
            {s.severity === 'outage' && <span className="faint">(bei Störungen nicht möglich)</span>}
          </span>
        </label>
        <div className="field">
          <span>Vorschau</span>
          <StatusCard m={preview} />
        </div>
        {err && <div className="error-box">{err}</div>}
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Defaults & features

function DefaultsTab({ config, update }: TabProps) {
  const f = config.features;
  const setF = (patch: Partial<SiteConfig['features']>) => update((c) => ({ ...c, features: { ...c.features, ...patch } }));
  return (
    <section className="card panel">
      <header>
        <h2>Layout und Funktionen</h2>
        <p>Das Standard-Layout gilt für alle, die nichts angepasst haben, und beim Zurücksetzen.</p>
      </header>
      <div className="group">
        <h3 className="section-title" style={{ margin: 0 }}>Funktionen</h3>
        <label className="check">
          <input type="checkbox" checked={f.allowCustomLayout} onChange={(e) => setF({ allowCustomLayout: e.target.checked })} /> Mitarbeitende dürfen ihr Layout anpassen
        </label>
        <label className="check">
          <input type="checkbox" checked={f.allowPersonalLinks} onChange={(e) => setF({ allowPersonalLinks: e.target.checked })} /> Eigene Links erlauben
        </label>
        <label className="check">
          <input type="checkbox" checked={f.showAllClear} onChange={(e) => setF({ showAllClear: e.target.checked })} /> "Alle Systeme in Betrieb" anzeigen, wenn keine Meldung aktiv ist
        </label>
      </div>
      <div className="group" style={{ maxWidth: 480 }}>
        <h3 className="section-title" style={{ margin: '8px 0 0' }}>Standard-Layout</h3>
        <LayoutEditor layout={config.defaultLayout} categories={config.categories} onChange={(l) => update((c) => ({ ...c, defaultLayout: l }))} />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Backup

function BackupTab({ dirty, onImported }: { dirty: boolean; onImported: (c: SiteConfig) => void }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const importFile = async (file: File) => {
    setErr('');
    if (dirty && !confirm('Es gibt ungespeicherte Änderungen. Diese gehen beim Import verloren. Fortfahren?')) return;
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setErr('Die Datei ist kein gültiges JSON.');
      return;
    }
    if (!confirm('Import ersetzt die gesamte Konfiguration und alle Statusmeldungen. Logos bleiben erhalten. Fortfahren?')) return;
    setBusy(true);
    try {
      const res = await api.post<{ config: SiteConfig }>('/api/admin/import', data);
      onImported(res.config);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card panel">
      <header>
        <h2>Import und Export</h2>
        <p>Sichert Konfiguration und Statusmeldungen als JSON, z. B. als Backup oder für den Übertrag von Test nach Produktion. Logos und persönliche Einstellungen sind nicht enthalten.</p>
      </header>
      <div className="toolbar">
        <a className="btn" href="/api/admin/export" download>
          Export herunterladen
        </a>
        <label className="btn">
          {busy ? 'Importiere …' : 'Datei importieren'}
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
      {err && <div className="error-box">{err}</div>}
    </section>
  );
}
