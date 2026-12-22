import { SECTION_IDS, type Category, type Link, type SiteConfig, type UserLayout, type UserPrefs } from '../../shared/schema';
import type { Messages } from './i18n/de';

export const uid = (prefix = '') =>
  `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const slugId = (title: string) => {
  const base = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `${base || 'x'}-${Math.random().toString(36).slice(2, 6)}`;
};

/** Effective layout: user layout if allowed, filled up with any sections/categories added later. */
export function effectiveLayout(config: SiteConfig, prefs: UserPrefs): UserLayout {
  const base = config.features.allowCustomLayout && prefs.layout ? prefs.layout : config.defaultLayout;
  const known = new Set(base.sections.map((s) => s.id));
  const sections = [...base.sections, ...SECTION_IDS.filter((id) => !known.has(id)).map((id) => ({ id, visible: true }))];
  // Collapsing is no layout change: it also works when the admin doesn't allow own layouts.
  return { ...base, sections, collapsedCategories: prefs.collapsed ?? base.collapsedCategories };
}

export function orderedCategories(categories: Category[], layout: UserLayout) {
  const pos = new Map(layout.categoryOrder.map((id, i) => [id, i]));
  return [...categories].sort((a, b) => (pos.get(a.id) ?? 1000 + categories.indexOf(a)) - (pos.get(b.id) ?? 1000 + categories.indexOf(b)));
}

export function moveItem<T>(list: T[], index: number, delta: number): T[] {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
}

/** Moves a link to another position, in the same or another category. */
export function moveLink(cats: Category[], fromCat: string, linkId: string, toCat: string, toIndex: number): Category[] {
  const source = cats.find((c) => c.id === fromCat);
  const link = source?.links.find((l) => l.id === linkId);
  if (!source || !link || !cats.some((c) => c.id === toCat)) return cats;
  const from = source.links.indexOf(link);
  // Within one category the removal shifts everything after it by one.
  const index = fromCat === toCat && from < toIndex ? toIndex - 1 : toIndex;
  if (fromCat === toCat && index === from) return cats;
  return cats.map((c) => {
    let links = c.links;
    if (c.id === fromCat) links = links.filter((l) => l.id !== linkId);
    if (c.id === toCat) {
      // Another category may already have a link with this id (ids are unique per category only).
      const clash = c.id !== fromCat && links.some((l) => l.id === linkId);
      const moved = clash ? { ...link, id: slugId(link.title) } : link;
      links = [...links.slice(0, index), moved, ...links.slice(index)];
    }
    return links === c.links ? c : { ...c, links };
  });
}

export function openUrl(url: string, newTab: boolean) {
  if (newTab) window.open(url, '_blank', 'noopener,noreferrer');
  else window.location.href = url;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Date is 05.11.2026 in every language (Swiss format); the time follows the language. */
export const formatDate = (d: Date) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
export const formatTime = (d: Date, t: Messages) => t.time.clock(pad(d.getHours()), pad(d.getMinutes()));
export const formatDateTime = (d: Date, t: Messages) => t.time.dateTime(formatDate(d), formatTime(d, t));

export function relativeDay(d: Date, t: Messages, now = new Date()) {
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86400000);
  if (diff === 0) return t.time.today(formatTime(d, t));
  if (diff === -1) return t.time.yesterday(formatTime(d, t));
  if (diff === 1) return t.time.tomorrow(formatTime(d, t));
  return formatDateTime(d, t);
}

/** For <input type="datetime-local"> */
export function toLocalInput(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value: string) {
  return value ? new Date(value).toISOString() : null;
}

export function greeting(t: Messages, now = new Date()) {
  const h = now.getHours();
  if (h < 5) return t.greeting.night;
  if (h < 11) return t.greeting.morning;
  if (h < 17) return t.greeting.day;
  if (h < 22) return t.greeting.evening;
  return t.greeting.night;
}

/** Splits a textarea into ranges (newline, comma, semicolon or space). */
export const splitRanges = (text: string) =>
  [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];

/** Quick syntax check for "10.0.0.0/8" or "2001:db8::/32". The server checks again on save. */
export function looksLikeRange(entry: string): boolean {
  const [addr, prefix, extra] = entry.split('/');
  if (extra !== undefined || (prefix !== undefined && !/^\d{1,3}$/.test(prefix))) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(addr)) {
    return addr.split('.').every((o) => Number(o) <= 255) && (prefix === undefined || Number(prefix) <= 32);
  }
  return /^[0-9a-f:.]+$/i.test(addr) && addr.includes(':') && (prefix === undefined || Number(prefix) <= 128);
}
