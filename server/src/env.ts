import { z } from 'zod';
import { parseRanges } from './ip.js';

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

  /** The one admin account. Without it the admin area is switched off. */
  ADMIN_USERNAME: optionalString,
  ADMIN_PASSWORD: optionalString,
  /** Comma separated IPs/CIDRs. When set, it overrides the ranges saved in the admin area. */
  ADMIN_ALLOWED_IPS: optionalString,
  SESSION_SECRET: optionalString,
  SESSION_MAX_AGE_HOURS: z.coerce.number().positive().max(24 * 7).default(8),
  /**
   * Number of reverse proxies in front of the app whose X-Forwarded-For can be trusted.
   * 0 = use the TCP peer address. Azure Container Apps: 1.
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),

  DATA_DIR: z.string().default('./data'),
  CACHE_TTL_SECONDS: z.coerce.number().nonnegative().default(10),

  /** Path of the built frontend. In dev Vite serves it. */
  WEB_DIR: z.string().default('dist/web'),
});

export type Env = z.infer<typeof envSchema> & {
  admin: { username: string; password: string } | null;
  /** Ranges from ADMIN_ALLOWED_IPS, or null when the admin area manages them. */
  envAllowedRanges: string[] | null;
  isProduction: boolean;
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Ungültige Konfiguration:\n${msg}`);
  }
  const e = parsed.data;

  let admin: Env['admin'] = null;
  if (e.ADMIN_USERNAME || e.ADMIN_PASSWORD) {
    if (!e.ADMIN_USERNAME || !e.ADMIN_PASSWORD) throw new Error('ADMIN_USERNAME und ADMIN_PASSWORD müssen beide gesetzt sein');
    if (e.ADMIN_PASSWORD.length < 12) throw new Error('ADMIN_PASSWORD muss mindestens 12 Zeichen lang sein');
    if (!e.SESSION_SECRET || e.SESSION_SECRET.length < 32) {
      throw new Error('Mit Admin-Konto muss SESSION_SECRET gesetzt und mindestens 32 Zeichen lang sein');
    }
    admin = { username: e.ADMIN_USERNAME, password: e.ADMIN_PASSWORD };
  }

  let envAllowedRanges: string[] | null = null;
  if (e.ADMIN_ALLOWED_IPS) {
    const list = e.ADMIN_ALLOWED_IPS.split(',').map((s) => s.trim()).filter(Boolean);
    try {
      parseRanges(list);
    } catch (err) {
      throw new Error(`ADMIN_ALLOWED_IPS: ${(err as Error).message}`);
    }
    envAllowedRanges = list;
  }

  return {
    ...e,
    PUBLIC_URL: e.PUBLIC_URL.replace(/\/+$/, ''),
    admin,
    envAllowedRanges,
    isProduction: e.NODE_ENV === 'production',
  };
}
