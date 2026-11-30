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

  // The Konami code ends with "b a", which lands in the focused search box: take it out again.
  useEffect(() => {
    if (!eggs) return;
    return onEgg((name) => name === 'konami' && setQ((v) => (v.toLowerCase().endsWith('ba') ? v.slice(0, -2) : v)));
  }, [eggs]);

  const matches = useMemo(() => {
    if (!search.suggestLinks) return [];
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
  }, [q, links, search.suggestLinks]);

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
    openUrl(search.urlTemplate.replace('{query}', encodeURIComponent(term)), search.openInNewTab);
  };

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
          placeholder={search.placeholder || t.search.placeholder}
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
        <span className="search-hint">{sel >= 0 ? t.search.hintLink : t.search.hintWeb}</span>
      </form>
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
