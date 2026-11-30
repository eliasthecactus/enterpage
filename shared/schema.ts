import { z } from 'zod';

/** Only http(s) URLs, so no javascript: or data: links can be injected. */
export const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Nur http- oder https-URLs erlaubt');

const id = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);
const shortText = (max: number) => z.string().trim().max(max);

export const SECTION_IDS = ['status', 'search', 'favorites', 'links', 'personal'] as const;
export const sectionId = z.enum(SECTION_IDS);
export type SectionId = z.infer<typeof sectionId>;

export const userLayoutSchema = z.object({
  theme: z.enum(['system', 'light', 'dark']).default('system'),
  density: z.enum(['comfortable', 'compact']).default('comfortable'),
  columns: z.union([z.literal('auto'), z.literal(2), z.literal(3), z.literal(4)]).default('auto'),
  linkStyle: z.enum(['cards', 'list']).default('list'),
  sections: z
    .array(z.object({ id: sectionId, visible: z.boolean() }))
    .max(SECTION_IDS.length)
    .default([
      { id: 'status', visible: true },
      { id: 'search', visible: true },
      { id: 'favorites', visible: true },
      { id: 'links', visible: true },
      { id: 'personal', visible: true },
    ]),
  categoryOrder: z.array(id).max(200).default([]),
  hiddenCategories: z.array(id).max(200).default([]),
  collapsedCategories: z.array(id).max(200).default([]),
  showClock: z.boolean().default(true),
  showGreeting: z.boolean().default(true),
});
export type UserLayout = z.infer<typeof userLayoutSchema>;

export const linkSchema = z.object({
  id,
  title: shortText(80).min(1),
  url: httpUrl,
  description: shortText(200).default(''),
  icon: shortText(500).default(''),
  keywords: z.array(shortText(40)).max(20).default([]),
  openInNewTab: z.boolean().default(false),
});
export type Link = z.infer<typeof linkSchema>;

export const categorySchema = z.object({
  id,
  title: shortText(80).min(1),
  icon: shortText(16).default(''),
  links: z.array(linkSchema).max(100).default([]),
});
export type Category = z.infer<typeof categorySchema>;

export const SEARCH_PROVIDERS = {
  google: 'https://www.google.com/search?q={query}',
  bing: 'https://www.bing.com/search?q={query}',
  duckduckgo: 'https://duckduckgo.com/?q={query}',
} as const;

export const siteConfigSchema = z.object({
  revision: z.number().int().nonnegative().default(0),
  branding: z
    .object({
      title: shortText(80).min(1).default('enterpage'),
      subtitle: shortText(160).default(''),
      pageTitle: shortText(80).default('Startseite'),
      accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2563eb'),
      showGreeting: z.boolean().default(true),
      showClock: z.boolean().default(true),
      footerText: shortText(300).default(''),
      hasLogoLight: z.boolean().default(false),
      hasLogoDark: z.boolean().default(false),
    })
    .default({}),
  search: z
    .object({
      enabled: z.boolean().default(true),
      provider: z.enum(['google', 'bing', 'duckduckgo', 'custom']).default('google'),
      urlTemplate: shortText(500)
        .refine((v) => v.includes('{query}') && /^https?:\/\//.test(v), 'Vorlage braucht http(s) und {query}')
        .default(SEARCH_PROVIDERS.google),
      placeholder: shortText(120).default('Im Web suchen oder Link finden'),
      openInNewTab: z.boolean().default(false),
      suggestLinks: z.boolean().default(true),
    })
    .default({}),
  categories: z.array(categorySchema).max(50).default([]),
  features: z
    .object({
      allowCustomLayout: z.boolean().default(true),
      allowPersonalLinks: z.boolean().default(true),
      showAllClear: z.boolean().default(true),
    })
    .default({}),
  defaultLayout: userLayoutSchema.default({}),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
});
export type SiteConfig = z.infer<typeof siteConfigSchema>;

export const SEVERITIES = ['outage', 'warning', 'maintenance', 'info', 'resolved'] as const;
export const severity = z.enum(SEVERITIES);
export type Severity = z.infer<typeof severity>;

const isoDate = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Ungültiges Datum')
  .nullable()
  .default(null);

export const statusInputSchema = z
  .object({
    severity,
    title: shortText(120).min(1),
    body: shortText(2000).default(''),
    service: shortText(80).default(''),
    startsAt: isoDate,
    endsAt: isoDate,
    pinned: z.boolean().default(false),
    dismissible: z.boolean().default(true),
  })
  .refine((s) => !s.startsAt || !s.endsAt || Date.parse(s.endsAt) > Date.parse(s.startsAt), {
    message: 'Ende muss nach dem Beginn liegen',
    path: ['endsAt'],
  });
export type StatusInput = z.infer<typeof statusInputSchema>;

export type StatusMessage = StatusInput & {
  id: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
};

export const personalLinkSchema = z.object({
  id,
  title: shortText(80).min(1),
  url: httpUrl,
});

export const userPrefsSchema = z.object({
  layout: userLayoutSchema.optional(),
  favorites: z.array(id).max(100).default([]),
  personalLinks: z.array(personalLinkSchema).max(50).default([]),
  dismissedStatus: z.array(id).max(200).default([]),
});
export type UserPrefs = z.infer<typeof userPrefsSchema>;

export interface SessionUser {
  id: string;
  name: string;
  /** Used for the greeting. From `given_name`, else the first word of the name. */
  firstName: string;
  email: string;
  isAdmin: boolean;
  method: 'sso' | 'local';
}

export interface Bootstrap {
  user: SessionUser;
  config: SiteConfig;
  status: StatusMessage[];
  prefs: UserPrefs;
}

export interface LoginInfo {
  title: string;
  subtitle: string;
  accentColor: string;
  hasLogoLight: boolean;
  hasLogoDark: boolean;
  sso: boolean;
  local: boolean;
}

const SEVERITY_RANK: Record<Severity, number> = { outage: 0, warning: 1, maintenance: 2, info: 3, resolved: 4 };

/** Messages visible at `now`, most severe first, pinned before unpinned, newest first. */
export function activeStatus(list: StatusMessage[], now = Date.now()): StatusMessage[] {
  return list
    .filter((m) => (!m.startsAt || Date.parse(m.startsAt) <= now) && (!m.endsAt || Date.parse(m.endsAt) > now))
    .sort(
      (a, b) =>
        SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
        Number(b.pinned) - Number(a.pinned) ||
        Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
}
