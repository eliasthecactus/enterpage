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
/** IPs or CIDR ranges ("10.0.0.0/8", "2001:db8::/32"). The server checks the syntax when saving. */
const ipRanges = z.array(z.string().trim().min(1).max(64)).max(50).default([]);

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
  /** Not empty: only clients from these ranges see the link. */
  includeRanges: ipRanges,
  /** Clients from these ranges never see the link, even when they are in includeRanges. */
  excludeRanges: ipRanges,
});
export type Link = z.infer<typeof linkSchema>;

export const categorySchema = z.object({
  id,
  title: shortText(80).min(1),
  /** Emoji or a library icon ("lib:truck"). */
  icon: shortText(40).default(''),
  links: z.array(linkSchema).max(100).default([]),
  /** Same rules as for links: applies to the whole category. */
  includeRanges: ipRanges,
  excludeRanges: ipRanges,
});
export type Category = z.infer<typeof categorySchema>;

export const SEARCH_PROVIDERS = {
  google: 'https://www.google.com/search?q={query}',
  bing: 'https://www.bing.com/search?q={query}',
  duckduckgo: 'https://duckduckgo.com/?q={query}',
} as const;

/** Raised when stored configs need a migration (see migrateConfig on the server). */
export const CONFIG_SCHEMA_VERSION = 1;

export const siteConfigSchema = z.object({
  /** 0: written before this field existed. */
  schemaVersion: z.number().int().nonnegative().default(0),
  revision: z.number().int().nonnegative().default(0),
  branding: z
    .object({
      /** Optional: leave empty when the logo already shows the name. */
      title: shortText(80).default('enterpage'),
      subtitle: shortText(160).default(''),
      /** Empty: title, else a translated default. */
      pageTitle: shortText(80).default(''),
      accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2563eb'),
      showGreeting: z.boolean().default(true),
      showClock: z.boolean().default(true),
      footerText: shortText(300).default(''),
      hasLogoLight: z.boolean().default(false),
      hasLogoDark: z.boolean().default(false),
    })
    .prefault({}),
  search: z
    .object({
      enabled: z.boolean().default(true),
      provider: z.enum(['google', 'bing', 'duckduckgo', 'custom']).default('google'),
      urlTemplate: shortText(500)
        .refine((v) => v.includes('{query}') && /^https?:\/\//.test(v), 'Vorlage braucht http(s) und {query}')
        .default(SEARCH_PROVIDERS.google),
      /** Empty: translated default in the viewer's language. */
      placeholder: shortText(120).default(''),
      openInNewTab: z.boolean().default(false),
      suggestLinks: z.boolean().default(true),
    })
    .prefault({}),
  categories: z.array(categorySchema).max(50).default([]),
  features: z
    .object({
      allowCustomLayout: z.boolean().default(true),
      allowPersonalLinks: z.boolean().default(true),
      showAllClear: z.boolean().default(true),
      /** Welcome screen on the first visit (language, name, search engine). Off: start page with defaults right away. */
      onboarding: z.boolean().default(true),
      /** Small surprises (Konami code, holidays, secret search phrases). Client side only. */
      easterEggs: z.boolean().default(true),
    })
    .prefault({}),
  defaultLayout: userLayoutSchema.prefault({}),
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

export const LANGUAGES = ['de', 'fr', 'it', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
export const languagePref = z.enum(['auto', ...LANGUAGES]);
export type LanguagePref = z.infer<typeof languagePref>;

/** "default" = whatever the admin configured, "custom" = the admin's own URL template. */
export const userSearchChoice = z.enum(['default', 'google', 'bing', 'duckduckgo', 'custom']);
export type UserSearchChoice = z.infer<typeof userSearchChoice>;

/** Personal settings. Stored only in the browser (localStorage), never on the server. */
export const userPrefsSchema = z.object({
  /** Empty: no greeting. */
  name: shortText(60).default(''),
  /** "auto" follows the browser language. */
  language: languagePref.default('auto'),
  search: userSearchChoice.default('default'),
  layout: userLayoutSchema.optional(),
  /** Collapsed categories. Unset: as in the layout. */
  collapsed: z.array(id).max(200).optional(),
  /** As many as there can be links, so marking one more never makes the settings invalid. */
  favorites: z.array(id).max(5000).default([]),
  personalLinks: z.array(personalLinkSchema).max(50).default([]),
  dismissedStatus: z.array(id).max(200).default([]),
});
export type UserPrefs = z.infer<typeof userPrefsSchema>;

/**
 * Reads stored settings and drops only what is invalid: single list entries where possible,
 * otherwise the field. One bad value must not cost people all their settings.
 */
export function repairPrefs(raw: unknown): UserPrefs | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const data = structuredClone(raw) as Record<string, unknown>;
  // Every round removes something, so this ends. The first round is enough in most cases.
  for (let round = 0; round < 10; round++) {
    const parsed = userPrefsSchema.safeParse(data);
    if (parsed.success) return parsed.data;
    const badItems = new Map<string, Set<number>>();
    for (const { path } of parsed.error.issues) {
      const [field, index] = path;
      if (typeof field !== 'string') return null;
      if (Array.isArray(data[field]) && typeof index === 'number') {
        badItems.set(field, (badItems.get(field) ?? new Set()).add(index));
      } else {
        delete data[field];
      }
    }
    for (const [field, bad] of badItems) {
      const list = data[field];
      if (Array.isArray(list)) data[field] = list.filter((_, i) => !bad.has(i));
    }
  }
  return null;
}

/** File format of the personal backup (export/import in the settings). */
export const userBackupSchema = z.object({
  app: z.literal('enterpage'),
  kind: z.literal('user-settings'),
  version: z.literal(1),
  exportedAt: z.string().optional(),
  prefs: userPrefsSchema,
});
export type UserBackup = z.infer<typeof userBackupSchema>;

/** What the public start page gets: no admin names, no planned or ended messages. */
export type PublicConfig = Omit<SiteConfig, 'updatedAt' | 'updatedBy'>;
export type PublicStatus = Omit<StatusMessage, 'createdBy' | 'updatedBy'>;
export interface HomeData {
  config: PublicConfig;
  status: PublicStatus[];
}

export const adminAccessSchema = z.object({
  /** IPs or CIDR ranges from which the admin area is reachable. Empty: everywhere. */
  allowedRanges: z.array(z.string().trim().min(1).max(64)).max(100).default([]),
});
export type AdminAccess = z.infer<typeof adminAccessSchema>;

export interface AdminAccessInfo extends AdminAccess {
  /** True when ADMIN_ALLOWED_IPS is set; the list then can't be changed in the UI. */
  managedByEnv: boolean;
  clientIp: string;
  /**
   * Set when the request came with X-Forwarded-For but TRUST_PROXY is 0: the app then sees
   * the proxy's address for every visitor, so IP ranges can't match.
   */
  ignoredForwardedFor: string | null;
}

const SEVERITY_RANK: Record<Severity, number> = { outage: 0, warning: 1, maintenance: 2, info: 3, resolved: 4 };

/** Messages visible at `now`, most severe first, pinned before unpinned, newest first. */
export function activeStatus<T extends PublicStatus>(list: T[], now = Date.now()): T[] {
  return list
    .filter((m) => (!m.startsAt || Date.parse(m.startsAt) <= now) && (!m.endsAt || Date.parse(m.endsAt) > now))
    .sort(
      (a, b) =>
        SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
        Number(b.pinned) - Number(a.pinned) ||
        Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
}
