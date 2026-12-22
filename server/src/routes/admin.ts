import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { adminAccessSchema, siteConfigSchema, statusInputSchema, type AdminAccessInfo, type StatusMessage } from '../../../shared/schema.js';
import { currentAdmin, requireAdmin, verifyAdmin } from '../auth.js';
import type { Env } from '../env.js';
import { collectIcons, findFavicon, ICON_MAX_BYTES, iconKey, IconError, isIconId, saveIcon, sniffImage, usedIcons } from '../icons.js';
import { ipAllowed, parseRanges } from '../ip.js';
import { migrateConfig, type Store } from '../store.js';
import type { Storage } from '../storage/types.js';
import { ASSET_NAMES } from './api.js';

const MAX_LOGO_BYTES = 512 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

const exportSchema = z.object({
  app: z.literal('enterpage'),
  version: z.literal(1),
  config: z.unknown(),
  status: z.array(z.unknown()).default([]),
  /** Own icons as base64, keyed by id. Older exports have none. */
  icons: z.record(z.string(), z.string().max(Math.ceil((ICON_MAX_BYTES * 4) / 3) + 4)).default({}),
});

const faviconBody = z.object({ url: z.string().trim().min(1).max(2000) });

const by = (req: FastifyRequest) => currentAdmin(req)!;

const loginBody = z.object({
  username: z.string().min(1).max(200),
  password: z.string().min(1).max(500),
});

/** Login and logout. Separate plugin, because everything in adminRoutes requires a session. */
export async function adminAuthRoutes(app: FastifyInstance, opts: { env: Env }) {
  const account = opts.env.admin!;

  app.post('/api/admin/login', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const body = loginBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Benutzername und Passwort angeben' });
    if (!verifyAdmin(account, body.data.username, body.data.password)) {
      req.log.warn({ ip: req.ip }, 'Admin-Anmeldung fehlgeschlagen');
      return reply.code(401).send({ error: 'Benutzername oder Passwort falsch' });
    }
    req.session.regenerate();
    req.session.set('admin', { username: account.username, at: Date.now() });
    req.log.info({ ip: req.ip }, 'Admin angemeldet');
    return { username: account.username };
  });

  app.post('/api/admin/logout', async (req) => {
    req.session.delete();
    return { ok: true };
  });

  app.get('/api/admin/me', async (req, reply) => {
    const username = currentAdmin(req);
    if (!username) return reply.code(401).send({ error: 'Nicht angemeldet' });
    req.session.touch();
    return { username };
  });
}

export async function adminRoutes(app: FastifyInstance, opts: { env: Env; store: Store; storage: Storage }) {
  const { env, store, storage } = opts;

  app.addHook('preHandler', requireAdmin);

  /** X-Forwarded-For that the app ignores because TRUST_PROXY is 0. */
  const ignoredForwardedFor = (req: FastifyRequest) => {
    const xff = req.headers['x-forwarded-for'];
    return env.TRUST_PROXY === 0 && xff ? String(xff).slice(0, 200) : null;
  };

  app.get('/api/admin/access', async (req): Promise<AdminAccessInfo> => {
    const managedByEnv = env.envAllowedRanges !== null;
    return {
      allowedRanges: env.envAllowedRanges ?? (await store.getAccess()).allowedRanges,
      managedByEnv,
      clientIp: req.ip,
      ignoredForwardedFor: ignoredForwardedFor(req),
    };
  });

  app.put('/api/admin/access', async (req, reply) => {
    if (env.envAllowedRanges) return reply.code(409).send({ error: 'Über ADMIN_ALLOWED_IPS festgelegt' });
    const input = adminAccessSchema.parse(req.body);
    const ranges = [...new Set(input.allowedRanges.map((r) => r.trim()).filter(Boolean))];
    for (const r of ranges) {
      try {
        parseRanges([r]);
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message, issues: [{ path: r, message: 'invalid' }] });
      }
    }
    // Saving a list that excludes yourself would lock you out immediately.
    if (!ipAllowed(ranges, req.ip)) {
      return reply.code(422).send({ error: 'Die eigene IP-Adresse liegt nicht in den Bereichen', code: 'lockout' });
    }
    const saved = await store.saveAccess({ allowedRanges: ranges });
    req.log.info({ by: by(req), ranges }, 'Admin-IP-Bereiche geändert');
    return { ...saved, managedByEnv: false, clientIp: req.ip, ignoredForwardedFor: ignoredForwardedFor(req) } satisfies AdminAccessInfo;
  });

  app.addContentTypeParser(IMAGE_TYPES, { parseAs: 'buffer', bodyLimit: MAX_LOGO_BYTES }, (_req, body, done) =>
    done(null, body),
  );

  app.get('/api/admin/config', async () => ({ config: await store.getConfig() }));

  /** Removes icons that no longer appear anywhere. Never fails the request. */
  const cleanIcons = (config: Parameters<typeof collectIcons>[1]) =>
    collectIcons(storage, config).then(
      (n) => n && app.log.info({ removed: n }, 'Unbenutzte Icons gelöscht'),
      (err) => app.log.warn({ err }, 'Icons aufräumen fehlgeschlagen'),
    );

  app.put('/api/admin/config', async (req) => {
    const config = await store.saveConfig(req.body, by(req));
    void cleanIcons(config);
    return { config };
  });

  // Own icon for a link or category: PNG or WebP, already scaled down by the admin page.
  app.post('/api/admin/icons', async (req, reply) => {
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ error: 'Bilddatei (PNG oder WebP) erwartet' });
    try {
      const id = await saveIcon(storage, req.body);
      return reply.code(201).send({ id, icon: `img:${id}` });
    } catch (err) {
      if (err instanceof IconError) return reply.code(err.statusCode).send({ error: err.message });
      throw err;
    }
  });

  // Fetches the icon of a web page for the admin page, which then scales it and uploads it as above.
  app.post('/api/admin/favicon', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { url } = faviconBody.parse(req.body);
    try {
      const icon = await findFavicon(url);
      return reply
        .header('Content-Type', icon.type)
        .header('Cache-Control', 'no-store')
        .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox")
        .send(icon.data);
    } catch (err) {
      if (err instanceof IconError) return reply.code(err.statusCode).send({ error: err.message });
      throw err;
    }
  });

  app.get('/api/admin/status', async () => {
    const list = await store.listStatus();
    return { status: [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)) };
  });

  app.post('/api/admin/status', async (req, reply) => {
    const msg = await store.createStatus(req.body, by(req));
    req.log.info({ id: msg.id, severity: msg.severity, by: msg.createdBy }, 'Statusmeldung erstellt');
    return reply.code(201).send({ status: msg });
  });

  app.put('/api/admin/status/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { status: await store.updateStatus(id, req.body, by(req)) };
  });

  app.delete('/api/admin/status/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    await store.deleteStatus(id);
    return reply.code(204).send();
  });

  app.put('/api/admin/assets/:name', async (req, reply) => {
    const { name } = req.params as { name: string };
    if (!(ASSET_NAMES as readonly string[]).includes(name)) return reply.code(404).send({ error: 'Unbekanntes Asset' });
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return reply.code(400).send({ error: 'Bilddatei (PNG, JPG, WebP oder SVG) erwartet' });
    }
    const type = sniffImage(req.body);
    if (!type || !IMAGE_TYPES.includes(type)) return reply.code(415).send({ error: 'Dateiformat nicht erkannt. Erlaubt: PNG, JPG, WebP, SVG' });
    await storage.putBlob(`assets/${name}`, req.body, type);
    const config = await store.setLogoFlag(name === 'logo-light' ? 'light' : 'dark', true, by(req));
    return { config };
  });

  app.delete('/api/admin/assets/:name', async (req, reply) => {
    const { name } = req.params as { name: string };
    if (!(ASSET_NAMES as readonly string[]).includes(name)) return reply.code(404).send({ error: 'Unbekanntes Asset' });
    await storage.delete(`assets/${name}`);
    const config = await store.setLogoFlag(name === 'logo-light' ? 'light' : 'dark', false, by(req));
    return { config };
  });

  app.get('/api/admin/export', async (_req, reply) => {
    const config = await store.getConfig();
    const icons: Record<string, string> = {};
    for (const id of usedIcons(config)) {
      const blob = isIconId(id) ? await storage.getBlob(iconKey(id)) : null;
      if (blob) icons[id] = blob.data.toString('base64');
    }
    const payload = {
      app: 'enterpage',
      version: 1,
      exportedAt: new Date().toISOString(),
      config,
      status: await store.listStatus(),
      icons,
    };
    const date = new Date().toISOString().slice(0, 10);
    return reply
      .header('Content-Disposition', `attachment; filename="enterpage-export-${date}.json"`)
      .send(payload);
  });

  app.post('/api/admin/import', { bodyLimit: 20 * 1024 * 1024 }, async (req, reply) => {
    const parsed = exportSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Keine gültige enterpage-Exportdatei' });
    const config = migrateConfig(siteConfigSchema.parse(parsed.data.config));
    const status = parsed.data.status.map((raw) => {
      const r = raw as Partial<StatusMessage>;
      const input = statusInputSchema.parse(raw);
      const now = new Date().toISOString();
      return {
        ...input,
        id: typeof r.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(r.id) ? r.id : crypto.randomUUID(),
        createdAt: r.createdAt ?? now,
        createdBy: r.createdBy ?? by(req),
        updatedAt: now,
        updatedBy: by(req),
      } satisfies StatusMessage;
    });
    // Icons first, so the imported config never points to missing files. Broken entries are skipped.
    let iconCount = 0;
    for (const [id, b64] of Object.entries(parsed.data.icons)) {
      if (!isIconId(id)) continue;
      try {
        if ((await saveIcon(storage, Buffer.from(b64, 'base64'))) === id) iconCount++;
      } catch (err) {
        if (!(err instanceof IconError)) throw err;
      }
    }
    const current = await store.getConfig();
    // Logo files are not part of the export, so keep the flags of this instance.
    const saved = await store.saveConfig(
      { ...config, branding: { ...config.branding, hasLogoLight: current.branding.hasLogoLight, hasLogoDark: current.branding.hasLogoDark } },
      by(req),
      { ignoreRevision: true },
    );
    await store.replaceStatus(status);
    req.log.info({ by: by(req), categories: saved.categories.length, status: status.length, icons: iconCount }, 'Konfiguration importiert');
    void cleanIcons(saved);
    return { config: saved, statusCount: status.length };
  });
}
