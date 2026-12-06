import { useEffect, useMemo, useRef, useState } from 'react';
import type { SiteConfig } from '../../../shared/schema';
import { fireEgg, onEgg, searchEgg } from '../eggs';
import { useT } from '../i18n';
import { openUrl } from '../util';
import { SearchIcon } from './Icons';
import { LinkIcon } from './LinkIcon';

export interface SearchLink {
  id: string;
  title: string;
  url: string;
  description?: string;
  icon?: string;
  keywords?: string[];
  category: string;
  openInNewTab?: boolean;
}

/** How long a probe may take before the search engine counts as unreachable. */
const PROBE_TIMEOUT_MS = 4000;
/** Probe again at most this often when the window gets focus. */
const PROBE_INTERVAL_MS = 60_000;

/**
 * Checks in the background whether the search engine answers, by loading its favicon.
 * An image request is allowed by the CSP (img-src https:), so no extra rule is needed.
 * null = not known yet (counts as reachable).
 */
function useReachable(urlTemplate: string): boolean | null {
  const [reachable, setReachable] = useState<boolean | null>(null);

  useEffect(() => {
    let origin: string;
    try {
      origin = new URL(urlTemplate.replace('{query}', 'x')).origin;
    } catch {
      setReachable(false);
      return;
    }
    let cancelled = false;
    let last = 0;
    let img: HTMLImageElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const done = (ok: boolean) => {
      clearTimeout(timer);
      if (img) img.onload = img.onerror = null;
      img = null;
      if (!cancelled) setReachable(ok);
    };
    const probe = () => {
      if (img) return;
      last = Date.now();
      if (!navigator.onLine) return done(false);
      img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => done(true);
      img.onerror = () => done(false);
      timer = setTimeout(() => done(false), PROBE_TIMEOUT_MS);
      img.src = `${origin}/favicon.ico?_=${last}`;
    };
    const onFocus = () => Date.now() - last > PROBE_INTERVAL_MS && probe();

    probe();
    window.addEventListener('online', probe);
    window.addEventListener('offline', probe);
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (img) img.onload = img.onerror = null;
      window.removeEventListener('online', probe);
      window.removeEventListener('offline', probe);
      window.removeEventListener('focus', onFocus);
    };
  }, [urlTemplate]);

  return reachable;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

export function Search({ search, links, eggs = false }: { search: SiteConfig['search']; links: SearchLink[]; eggs?: boolean }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(-1);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Without a reachable search engine the box only searches the links.
  const linksOnly = useReachable(search.urlTemplate) === false;

  // The Konami code ends with "b a", which lands in the focused search box: take it out again.
  useEffect(() => {
    if (!eggs) return;
    return onEgg((name) => name === 'konami' && setQ((v) => (v.toLowerCase().endsWith('ba') ? v.slice(0, -2) : v)));
  }, [eggs]);

  const matches = useMemo(() => {
    if (!search.suggestLinks && !linksOnly) return [];
    const terms = norm(q).split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];
    return links
      .map((l) => {
        const title = norm(l.title);
        const hay = norm([l.title, l.description, l.category, ...(l.keywords ?? [])].join(' '));
        if (!terms.every((t) => hay.includes(t))) return null;
        const score = title.startsWith(terms[0]) ? 0 : title.includes(terms[0]) ? 1 : 2;
        return { l, score };
      })
      .filter((x): x is { l: SearchLink; score: number } => x !== null)
      .sort((a, b) => a.score - b.score || a.l.title.localeCompare(b.l.title))
      .slice(0, 6)
      .map((x) => x.l);
  }, [q, links, search.suggestLinks, linksOnly]);

  const submit = () => {
    if (sel >= 0 && matches[sel]) {
      const l = matches[sel];
      openUrl(l.url, !!l.openInNewTab);
      return;
    }
    const term = q.trim();
    if (!term) return;
    const egg = eggs ? searchEgg(term) : null;
    if (egg) {
      fireEgg(egg);
      setQ('');
      return;
    }
    if (linksOnly) {
      if (matches[0]) openUrl(matches[0].url, !!matches[0].openInNewTab);
      return;
    }
    openUrl(search.urlTemplate.replace('{query}', encodeURIComponent(term)), search.openInNewTab);
  };

  const noMatch = linksOnly && open && q.trim() !== '' && matches.length === 0;
  const showList = open && matches.length > 0;

  return (
    <div className="search" role="search">
      <form
        className="search-box"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <SearchIcon size={20} />
        <label className="sr-only" htmlFor="q">
          {t.search.label}
        </label>
        <input
          id="q"
          ref={inputRef}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          placeholder={linksOnly ? t.search.placeholderLinksOnly : search.placeholder || t.search.placeholder}
          value={q}
          role="combobox"
          aria-expanded={showList}
          aria-controls="suggest"
          aria-activedescendant={sel >= 0 ? `sug-${sel}` : undefined}
          onChange={(e) => {
            setQ(e.target.value);
            setSel(-1);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && matches.length) {
              e.preventDefault();
              setSel((s) => (s + 1) % matches.length);
            } else if (e.key === 'ArrowUp' && matches.length) {
              e.preventDefault();
              setSel((s) => (s <= 0 ? matches.length - 1 : s - 1));
            } else if (e.key === 'Escape') {
              setQ('');
              setSel(-1);
            }
          }}
        />
        <span className="search-hint" title={linksOnly ? t.search.unreachable : undefined}>
          {sel >= 0 || (linksOnly && matches.length > 0) ? t.search.hintLink : linksOnly ? t.search.hintLinksOnly : t.search.hintWeb}
        </span>
      </form>
      {noMatch && (
        <ul className="suggest" role="status">
          <li className="suggest-empty">{t.search.noLinks}</li>
        </ul>
      )}
      {showList && (
        <ul className="suggest" id="suggest" role="listbox" aria-label={t.search.suggestions}>
          {matches.map((l, i) => (
            <li
              key={l.id}
              id={`sug-${i}`}
              role="option"
              aria-selected={i === sel}
              onMouseEnter={() => setSel(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                openUrl(l.url, !!l.openInNewTab);
              }}
            >
              <LinkIcon icon={l.icon} url={l.url} title={l.title} />
              <div className="link-text">
                <div className="link-title">{l.title}</div>
                {l.description && <div className="link-desc">{l.description}</div>}
              </div>
              <span className="s-meta">{l.category}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
