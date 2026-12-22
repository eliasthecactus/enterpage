import { useEffect, useMemo, useRef, useState } from 'react';
import type { SiteConfig } from '../../../shared/schema';
import { exactLink, matchLinks } from '../../../shared/search';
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
 * Checks in the background whether the search engine's server answers. Any answer counts, also a 404: the
 * content can't be read across origins and doesn't matter. The server lists the origin in the CSP (connect-src).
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
    // Browsers block http requests from an https page, so there is no way to check. Opening the search works.
    const checkable = !(window.location.protocol === 'https:' && origin.startsWith('http:'));
    let cancelled = false;
    let last = 0;
    let running: AbortController | null = null;
    let blocked = false;

    // Blocked by the CSP: the server redirected elsewhere (so it does answer), or the page still has an
    // older CSP. Neither means that the search engine is down.
    const onViolation = (e: SecurityPolicyViolationEvent) => {
      if (e.effectiveDirective === 'connect-src' && e.blockedURI.startsWith(origin)) blocked = true;
    };
    const probe = async () => {
      if (running) return;
      last = Date.now();
      if (!navigator.onLine) return setReachable(false);
      if (!checkable) return setReachable(true);
      const ctrl = new AbortController();
      running = ctrl;
      blocked = false;
      const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
      let ok = true;
      try {
        await fetch(`${origin}/favicon.ico`, {
          mode: 'no-cors',
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          signal: ctrl.signal,
        });
      } catch {
        // The violation event may arrive just after the error.
        await new Promise((r) => setTimeout(r, 50));
        ok = blocked;
      }
      clearTimeout(timer);
      running = null;
      if (!cancelled) setReachable(ok);
    };
    const onFocus = () => Date.now() - last > PROBE_INTERVAL_MS && void probe();
    document.addEventListener('securitypolicyviolation', onViolation);

    void probe();
    window.addEventListener('online', probe);
    window.addEventListener('offline', probe);
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      running?.abort();
      document.removeEventListener('securitypolicyviolation', onViolation);
      window.removeEventListener('online', probe);
      window.removeEventListener('offline', probe);
      window.removeEventListener('focus', onFocus);
    };
  }, [urlTemplate]);

  return reachable;
}

/** Leaves the page without a history entry, so "back" doesn't land on /?q= and run the search again. */
const go = (url: string) => window.location.replace(url);

export function Search({
  search,
  links,
  eggs = false,
  initialQuery = '',
}: {
  search: SiteConfig['search'];
  links: SearchLink[];
  eggs?: boolean;
  /** From /?q=…, e.g. when the page is the browser's search engine. */
  initialQuery?: string;
}) {
  const t = useT();
  const [q, setQ] = useState(initialQuery);
  const [sel, setSel] = useState(-1);
  const [open, setOpen] = useState(initialQuery !== '');
  // Came from /?q=: always search the links, even when the admin turned link suggestions off.
  const fromUrl = initialQuery !== '';
  const urlHandled = useRef(!fromUrl);
  const inputRef = useRef<HTMLInputElement>(null);
  const reachable = useReachable(search.urlTemplate);
  // Without a reachable (or enabled) search engine the box only searches the links.
  const linksOnly = !search.enabled || reachable === false;

  // The Konami code ends with "b a", which lands in the focused search box: take it out again.
  useEffect(() => {
    if (!eggs) return;
    return onEgg((name) => name === 'konami' && setQ((v) => (v.toLowerCase().endsWith('ba') ? v.slice(0, -2) : v)));
  }, [eggs]);

  const matches = useMemo(
    () => (search.suggestLinks || linksOnly || fromUrl ? matchLinks(links, q) : []),
    [q, links, search.suggestLinks, linksOnly, fromUrl],
  );

  // /?q=…: a link with exactly this title opens right away. Without any matching link the query goes to the
  // web search, once it is known to be reachable. Otherwise the page shows the matching links.
  useEffect(() => {
    if (urlHandled.current) return;
    const exact = exactLink(links, q);
    if (exact) return go(exact.url);
    if (matches.length === 0 && search.enabled && reachable === null) return; // wait for the probe
    if (matches.length === 0 && !linksOnly) return go(search.urlTemplate.replace('{query}', encodeURIComponent(q.trim())));
    urlHandled.current = true;
    // Enter then opens the best link instead of searching the web for what was just searched.
    if (matches.length > 0) setSel(0);
    window.history.replaceState(null, '', window.location.pathname);
  }, [links, q, matches.length, search.enabled, search.urlTemplate, reachable, linksOnly]);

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
