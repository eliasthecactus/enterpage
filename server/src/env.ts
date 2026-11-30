import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  HOST: z.string().default('0.0.0.0'),
  PUBLIC_URL: z.string().url().default('http://localhost:8080'),
  LOG_LEVEL: z.string().default('info'),

  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET muss mindestens 32 Zeichen lang sein'),
  SESSION_MAX_AGE_HOURS: z.coerce.number().positive().default(12),

  OIDC_ISSUER: optionalString,
  OIDC_CLIENT_ID: optionalString,
  OIDC_CLIENT_SECRET: optionalString,
  OIDC_SCOPES: z.string().default('openid profile email'),
  ADMIN_ROLE: z.string().default('Enterpage.Admin'),
  ADMIN_GROUP_IDS: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : [])),
  SSO_LOGOUT: bool,

  LOCAL_ADMIN_USERNAME: optionalString,
  LOCAL_ADMIN_PASSWORD: optionalString,
  LOCAL_USER_USERNAME: optionalString,
  LOCAL_USER_PASSWORD: optionalString,

  STORAGE_DRIVER: z.enum(['file', 'azure-blob']).default('file'),
  DATA_DIR: z.string().default('./data'),
  AZURE_STORAGE_ACCOUNT_URL: optionalString,
  AZURE_STORAGE_CONNECTION_STRING: optionalString,
  AZURE_STORAGE_CONTAINER: z.string().default('enterpage'),
  CACHE_TTL_SECONDS: z.coerce.number().nonnegative().default(10),

  /** Path of the built frontend. Empty in dev, where Vite serves it. */
  WEB_DIR: z.string().default('dist/web'),
});

export interface LocalAccount {
  username: string;
  password: string;
  isAdmin: boolean;
}

export type Env = z.infer<typeof envSchema> & {
  ssoEnabled: boolean;
  localAccounts: LocalAccount[];
  isProduction: boolean;
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Ungültige Konfiguration:\n${msg}`);
  }
  const e = parsed.data;

  const oidcParts = [e.OIDC_ISSUER, e.OIDC_CLIENT_ID, e.OIDC_CLIENT_SECRET];
  const ssoEnabled = oidcParts.every(Boolean);
  if (!ssoEnabled && oidcParts.some(Boolean)) {
    throw new Error('Für SSO müssen OIDC_ISSUER, OIDC_CLIENT_ID und OIDC_CLIENT_SECRET gesetzt sein');
  }

  const localAccounts: LocalAccount[] = [];
  const addLocal = (username: string | undefined, password: string | undefined, isAdmin: boolean, label: string) => {
    if (!username && !password) return;
    if (!username || !password) throw new Error(`${label}: Benutzername und Passwort müssen beide gesetzt sein`);
    if (password.length < 12) throw new Error(`${label}: Passwort muss mindestens 12 Zeichen lang sein`);
    localAccounts.push({ username, password, isAdmin });
  };
  addLocal(e.LOCAL_ADMIN_USERNAME, e.LOCAL_ADMIN_PASSWORD, true, 'LOCAL_ADMIN');
  addLocal(e.LOCAL_USER_USERNAME, e.LOCAL_USER_PASSWORD, false, 'LOCAL_USER');
  if (localAccounts.length === 2 && localAccounts[0].username === localAccounts[1].username) {
    throw new Error('LOCAL_ADMIN_USERNAME und LOCAL_USER_USERNAME müssen sich unterscheiden');
  }

  if (!ssoEnabled && localAccounts.length === 0) {
    throw new Error('Keine Login-Methode konfiguriert: OIDC_* oder LOCAL_* setzen');
  }
  if (e.STORAGE_DRIVER === 'azure-blob' && !e.AZURE_STORAGE_ACCOUNT_URL && !e.AZURE_STORAGE_CONNECTION_STRING) {
    throw new Error('Für STORAGE_DRIVER=azure-blob AZURE_STORAGE_ACCOUNT_URL oder AZURE_STORAGE_CONNECTION_STRING setzen');
  }

  return {
    ...e,
    PUBLIC_URL: e.PUBLIC_URL.replace(/\/+$/, ''),
    ssoEnabled,
    localAccounts,
    isProduction: e.NODE_ENV === 'production',
  };
}
