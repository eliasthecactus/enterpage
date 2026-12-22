import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import {
  adminAccessSchema,
  CONFIG_SCHEMA_VERSION,
  siteConfigSchema,
  statusInputSchema,
  type AdminAccess,
  type SiteConfig,
  type StatusInput,
  type StatusMessage,
} from '../../shared/schema.js';
import { parseRanges } from './ip.js';
import { ConflictError, type Storage } from './storage/types.js';

const CONFIG_KEY = 'config.json';
const STATUS_KEY = 'status.json';
/** Kept apart from config.json, because config is public and this is not. */
const ACCESS_KEY = 'access.json';
/**
 * Before multi-language support these German defaults were stored as values.
 * Empty now means "translated default", so drop them when they were never changed.
 * Only for configs from before schemaVersion 1: later on, these texts are what the admin typed.
 */
export function migrateConfig(config: SiteConfig): SiteConfig {
  if (config.schemaVersion >= CONFIG_SCHEMA_VERSION) return config;
  const { branding, search } = config;
  return {
    ...config,
    schemaVersion: CONFIG_SCHEMA_VERSION,
    branding: { ...branding, pageTitle: branding.pageTitle === 'Startseite' ? '' : branding.pageTitle },
    search: { ...search, placeholder: search.placeholder === 'Im Web suchen oder Link finden' ? '' : search.placeholder },
  };
}

type RangeFields = { includeRanges: string[]; excludeRanges: string[] };

/** Trims and de-duplicates the IP ranges of categories and links and rejects invalid ones with the field path. */
function cleanLinkRanges(config: SiteConfig): SiteConfig {
  const issues: ZodError['issues'] = [];
  const clean = <T extends RangeFields>(item: T, at: (string | number)[]): T => {
    const one = (field: keyof RangeFields) => {
      const ranges = [...new Set(item[field].map((r) => r.trim()).filter(Boolean))];
      ranges.forEach((r, ri) => {
        try {
          parseRanges([r]);
        } catch (err) {
          issues.push({ code: 'custom', path: [...at, field, ri], message: (err as Error).message, input: r });
        }
      });
      return ranges;
    };
    return { ...item, includeRanges: one('includeRanges'), excludeRanges: one('excludeRanges') };
  };
  const categories = config.categories.map((cat, ci) => ({
    ...clean(cat, ['categories', ci]),
    links: cat.links.map((link, li) => clean(link, ['categories', ci, 'links', li])),
  }));
  if (issues.length) throw new ZodError(issues);
  return { ...config, categories };
}

export class RevisionConflict extends Error {
  constructor(readonly current: number) {
    super('Die Konfiguration wurde zwischenzeitlich geändert. Bitte neu laden.');
  }
}

export class NotFound extends Error {}

interface StatusDoc {
  messages: StatusMessage[];
}

/** First-run content, so a fresh instance shows something useful. */
export function seedConfig(): SiteConfig {
  return siteConfigSchema.parse({
    schemaVersion: CONFIG_SCHEMA_VERSION,
    branding: { title: 'enterpage', subtitle: 'Alles Wichtige für deinen Arbeitstag' },
    categories: [
      {
        id: 'business',
        title: 'Business-Systeme',
        icon: '🏢',
        links: [
          { id: 'erp', title: 'ERP', url: 'https://erp.example.ch', description: 'Aufträge, Kunden, Lager', icon: '📦', keywords: ['abacus', 'sap'] },
          { id: 'dms', title: 'DMS', url: 'https://dms.example.ch', description: 'Dokumentenablage', icon: '🗂️', keywords: ['dokumente', 'ablage'] },
          { id: 'crm', title: 'CRM', url: 'https://crm.example.ch', description: 'Kontakte und Verkaufschancen', icon: '🤝' },
        ],
      },
      {
        id: 'collab',
        title: 'Zusammenarbeit',
        icon: '💬',
        links: [
          { id: 'outlook', title: 'Outlook', url: 'https://outlook.office.com', description: 'E-Mail und Kalender', keywords: ['mail'] },
          { id: 'teams', title: 'Teams', url: 'https://teams.microsoft.com', description: 'Chat und Meetings' },
          { id: 'sharepoint', title: 'Intranet', url: 'https://www.office.com/launch/sharepoint', description: 'News und Dokumente' },
        ],
      },
      {
        id: 'service',
        title: 'Support und Personal',
        icon: '🛟',
        links: [
          { id: 'helpdesk', title: 'IT-Helpdesk', url: 'https://helpdesk.example.ch', description: 'Ticket eröffnen', icon: '🛠️', keywords: ['ticket', 'support'] },
          { id: 'hr', title: 'HR-Portal', url: 'https://hr.example.ch', description: 'Ferien, Spesen, Lohnabrechnung', icon: '🧾', keywords: ['ferien', 'spesen', 'lohn'] },
        ],
      },
    ],
  });
}

export class Store {
  private configCache?: { value: SiteConfig; etag: string; at: number };
  private statusCache?: { value: StatusMessage[]; etag: string; at: number };
  private accessCache?: { value: AdminAccess; at: number };

  constructor(
    private readonly storage: Storage,
    private readonly ttlMs: number,
  ) {}

  private fresh(entry?: { at: number }) {
    return entry && Date.now() - entry.at < this.ttlMs;
  }

  // ---------- config ----------

  private async loadConfig(): Promise<{ value: SiteConfig; etag: string; at: number }> {
    if (this.fresh(this.configCache)) return this.configCache!;
    const stored = await this.storage.getJson<unknown>(CONFIG_KEY);
    if (!stored) {
      const seed = seedConfig();
      try {
        const etag = await this.storage.putJson(CONFIG_KEY, seed, null);
        this.configCache = { value: seed, etag, at: Date.now() };
      } catch (err) {
        if (!(err instanceof ConflictError)) throw err;
        // Another replica seeded at the same moment: read theirs.
        return this.loadConfig();
      }
      return this.configCache!;
    }
    // Parsing fills in defaults for fields added in newer versions.
    this.configCache = { value: migrateConfig(siteConfigSchema.parse(stored.value)), etag: stored.etag, at: Date.now() };
    return this.configCache;
  }

  async getConfig(): Promise<SiteConfig> {
    return (await this.loadConfig()).value;
  }

  /** Saves the whole config. `input.revision` must equal the stored revision. */
  async saveConfig(input: unknown, by: string, opts: { ignoreRevision?: boolean } = {}): Promise<SiteConfig> {
    const parsed = cleanLinkRanges(siteConfigSchema.parse(input));
    this.configCache = undefined;
    const current = await this.loadConfig();
    if (!opts.ignoreRevision && parsed.revision !== current.value.revision) {
      throw new RevisionConflict(current.value.revision);
    }
    const next: SiteConfig = {
      ...parsed,
      schemaVersion: CONFIG_SCHEMA_VERSION,
      // Logo flags are owned by the asset endpoints, not by the form.
      branding: {
        ...parsed.branding,
        hasLogoLight: current.value.branding.hasLogoLight,
        hasLogoDark: current.value.branding.hasLogoDark,
      },
      revision: current.value.revision + 1,
      updatedAt: new Date().toISOString(),
      updatedBy: by,
    };
    try {
      const etag = await this.storage.putJson(CONFIG_KEY, next, current.etag);
      this.configCache = { value: next, etag, at: Date.now() };
    } catch (err) {
      this.configCache = undefined;
      if (err instanceof ConflictError) throw new RevisionConflict(current.value.revision);
      throw err;
    }
    return next;
  }

  async setLogoFlag(variant: 'light' | 'dark', present: boolean, by: string) {
    for (let attempt = 0; attempt < 3; attempt++) {
      this.configCache = undefined;
      const current = await this.loadConfig();
      const key = variant === 'light' ? 'hasLogoLight' : 'hasLogoDark';
      const next: SiteConfig = {
        ...current.value,
        branding: { ...current.value.branding, [key]: present },
        revision: current.value.revision + 1,
        updatedAt: new Date().toISOString(),
        updatedBy: by,
      };
      try {
        const etag = await this.storage.putJson(CONFIG_KEY, next, current.etag);
        this.configCache = { value: next, etag, at: Date.now() };
        return next;
      } catch (err) {
        if (!(err instanceof ConflictError)) throw err;
      }
    }
    throw new RevisionConflict(-1);
  }

  // ---------- status ----------

  private async loadStatus() {
    if (this.fresh(this.statusCache)) return this.statusCache!;
    const stored = await this.storage.getJson<StatusDoc>(STATUS_KEY);
    this.statusCache = {
      value: stored?.value.messages ?? [],
      etag: stored?.etag ?? '',
      at: Date.now(),
    };
    return this.statusCache;
  }

  async listStatus(): Promise<StatusMessage[]> {
    return (await this.loadStatus()).value;
  }

  /** Read-modify-write with retry, since status edits on different messages should not block each other. */
  private async mutateStatus<T>(fn: (list: StatusMessage[]) => { list: StatusMessage[]; result: T }): Promise<T> {
    for (let attempt = 0; attempt < 5; attempt++) {
      this.statusCache = undefined;
      const current = await this.loadStatus();
      const { list, result } = fn(structuredClone(current.value));
      try {
        const etag = await this.storage.putJson<StatusDoc>(STATUS_KEY, { messages: list }, current.etag || null);
        this.statusCache = { value: list, etag, at: Date.now() };
        return result;
      } catch (err) {
        if (!(err instanceof ConflictError)) throw err;
      }
    }
    throw new ConflictError();
  }

  createStatus(input: unknown, by: string): Promise<StatusMessage> {
    const data: StatusInput = statusInputSchema.parse(input);
    const now = new Date().toISOString();
    const msg: StatusMessage = {
      ...data,
      dismissible: data.severity === 'outage' ? false : data.dismissible,
      id: randomUUID(),
      createdAt: now,
      createdBy: by,
      updatedAt: now,
      updatedBy: by,
    };
    return this.mutateStatus((list) => ({ list: [msg, ...list], result: msg }));
  }

  updateStatus(id: string, input: unknown, by: string): Promise<StatusMessage> {
    const data: StatusInput = statusInputSchema.parse(input);
    return this.mutateStatus((list) => {
      const idx = list.findIndex((m) => m.id === id);
      if (idx < 0) throw new NotFound('Meldung nicht gefunden');
      const msg: StatusMessage = {
        ...list[idx],
        ...data,
        dismissible: data.severity === 'outage' ? false : data.dismissible,
        updatedAt: new Date().toISOString(),
        updatedBy: by,
      };
      list[idx] = msg;
      return { list, result: msg };
    });
  }

  deleteStatus(id: string): Promise<void> {
    return this.mutateStatus((list) => {
      const next = list.filter((m) => m.id !== id);
      if (next.length === list.length) throw new NotFound('Meldung nicht gefunden');
      return { list: next, result: undefined };
    });
  }

  async replaceStatus(messages: StatusMessage[]) {
    await this.mutateStatus(() => ({ list: messages, result: undefined }));
  }

  // ---------- admin access ----------

  async getAccess(): Promise<AdminAccess> {
    if (this.fresh(this.accessCache)) return this.accessCache!.value;
    const stored = await this.storage.getJson<unknown>(ACCESS_KEY);
    const parsed = adminAccessSchema.safeParse(stored?.value ?? {});
    // A broken file must not open the admin area to everyone: fall back to "nowhere".
    const value = parsed.success ? parsed.data : { allowedRanges: ['127.0.0.1/32'] };
    this.accessCache = { value, at: Date.now() };
    return value;
  }

  async saveAccess(input: unknown): Promise<AdminAccess> {
    const access = adminAccessSchema.parse(input);
    parseRanges(access.allowedRanges);
    await this.storage.putJson(ACCESS_KEY, access);
    this.accessCache = { value: access, at: Date.now() };
    return access;
  }
}
