import { createHash, randomUUID } from 'node:crypto';
import {
  siteConfigSchema,
  statusInputSchema,
  userPrefsSchema,
  type SiteConfig,
  type StatusInput,
  type StatusMessage,
  type UserPrefs,
} from '../../shared/schema.js';
import { ConflictError, type Storage } from './storage/types.js';

const CONFIG_KEY = 'config.json';
const STATUS_KEY = 'status.json';
const prefsKey = (userId: string) => `prefs/${createHash('sha256').update(userId).digest('hex')}.json`;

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
    this.configCache = { value: siteConfigSchema.parse(stored.value), etag: stored.etag, at: Date.now() };
    return this.configCache;
  }

  async getConfig(): Promise<SiteConfig> {
    return (await this.loadConfig()).value;
  }

  /** Saves the whole config. `input.revision` must equal the stored revision. */
  async saveConfig(input: unknown, by: string, opts: { ignoreRevision?: boolean } = {}): Promise<SiteConfig> {
    const parsed = siteConfigSchema.parse(input);
    this.configCache = undefined;
    const current = await this.loadConfig();
    if (!opts.ignoreRevision && parsed.revision !== current.value.revision) {
      throw new RevisionConflict(current.value.revision);
    }
    const next: SiteConfig = {
      ...parsed,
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

  // ---------- prefs ----------

  async getPrefs(userId: string): Promise<UserPrefs> {
    const stored = await this.storage.getJson<unknown>(prefsKey(userId));
    const parsed = userPrefsSchema.safeParse(stored?.value ?? {});
    return parsed.success ? parsed.data : userPrefsSchema.parse({});
  }

  async savePrefs(userId: string, input: unknown): Promise<UserPrefs> {
    const prefs = userPrefsSchema.parse(input);
    await this.storage.putJson(prefsKey(userId), prefs);
    return prefs;
  }
}
