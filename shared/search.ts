/** Link search shared by the start page and the browser suggestions endpoint. */

export interface SearchableLink {
  title: string;
  description?: string;
  keywords?: string[];
  category: string;
}

/** Lower case without accents, so "Ferien" finds "férien" and the other way round. */
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Links containing every search word, best first: title starts with the first word, then title contains it. */
export function matchLinks<T extends SearchableLink>(links: T[], query: string, limit = 6): T[] {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  return links
    .map((l) => {
      const title = normalize(l.title);
      const hay = normalize([l.title, l.description, l.category, ...(l.keywords ?? [])].join(' '));
      if (!terms.every((t) => hay.includes(t))) return null;
      const score = title === terms.join(' ') ? -1 : title.startsWith(terms[0]) ? 0 : title.includes(terms[0]) ? 1 : 2;
      return { l, score };
    })
    .filter((x): x is { l: T; score: number } => x !== null)
    .sort((a, b) => a.score - b.score || a.l.title.localeCompare(b.l.title))
    .slice(0, limit)
    .map((x) => x.l);
}

/** The link whose title is exactly the query (ignoring case and accents), if there is exactly one. */
export function exactLink<T extends SearchableLink>(links: T[], query: string): T | null {
  const q = normalize(query.trim()).replace(/\s+/g, ' ');
  if (!q) return null;
  const hits = links.filter((l) => normalize(l.title).replace(/\s+/g, ' ') === q);
  return hits.length === 1 ? hits[0] : null;
}
