import { SECTION_IDS, type Category, type Link, type SiteConfig, type UserLayout, type UserPrefs } from '../../shared/schema';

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
  return { ...base, sections };
}

export function orderedCategories(categories: Category[], layout: UserLayout) {
  const pos = new Map(layout.categoryOrder.map((id, i) => [id, i]));
  return [...categories].sort((a, b) => (pos.get(a.id) ?? 1000 + categories.indexOf(a)) - (pos.get(b.id) ?? 1000 + categories.indexOf(b)));
}

export function allLinks(config: SiteConfig): (Link & { category: string })[] {
  return config.categories.flatMap((c) => c.links.map((l) => ({ ...l, category: c.title })));
}

export function moveItem<T>(list: T[], index: number, delta: number): T[] {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
}

export function openUrl(url: string, newTab: boolean) {
  if (newTab) window.open(url, '_blank', 'noopener,noreferrer');
  else window.location.href = url;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Swiss formats: 05.11.2026 and 13.30 Uhr */
export const formatDate = (d: Date) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
export const formatTime = (d: Date) => `${pad(d.getHours())}.${pad(d.getMinutes())}`;
export const formatDateTime = (d: Date) => `${formatDate(d)}, ${formatTime(d)} Uhr`;

export function relativeDay(d: Date, now = new Date()) {
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86400000);
  if (diff === 0) return `heute, ${formatTime(d)} Uhr`;
  if (diff === -1) return `gestern, ${formatTime(d)} Uhr`;
  if (diff === 1) return `morgen, ${formatTime(d)} Uhr`;
  return formatDateTime(d);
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

export function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 5) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 17) return 'Guten Tag';
  if (h < 22) return 'Guten Abend';
  return 'Gute Nacht';
}

export const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
