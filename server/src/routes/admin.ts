import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { siteConfigSchema, statusInputSchema, type StatusMessage } from '../../../shared/schema.js';
import { currentUser, requireAdmin } from '../auth/session.js';
import type { Store } from '../store.js';
import type { Storage } from '../storage/types.js';
import { ASSET_NAMES } from './api.js';

const MAX_LOGO_BYTES = 512 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

/** Checks the file content, not just the declared Content-Type. */
function sniffImage(buf: Buffer): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  const head = buf.subarray(0, 1024).toString('utf8').trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  return null;
}

const exportSchema = z.object({
  app: z.literal('enterpage'),
  version: z.literal(1),
  config: z.unknown(),
  status: z.array(z.unknown()).default([]),
});

const by = (req: FastifyRequest) => {
  const u = currentUser(req)!;
  return u.email || u.name;
};

export async function adminRoutes(app: FastifyInstance, opts: { store: Store; storage: Storage }) {
  const { store, storage } = opts;

  app.addHook('preHandler', requireAdmin);

  app.addContentTypeParser(IMAGE_TYPES, { parseAs: 'buffer', bodyLimit: MAX_LOGO_BYTES }, (_req, body, done) =>
    done(null, body),
  );

  app.get('/api/admin/config', async () => ({ config: await store.getConfig() }));

  app.put('/api/admin/config', async (req) => ({ config: await store.saveConfig(req.body, by(req)) }));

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
    if (!type) return reply.code(415).send({ error: 'Dateiformat nicht erkannt. Erlaubt: PNG, JPG, WebP, SVG' });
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
    const payload = {
      app: 'enterpage',
      version: 1,
      exportedAt: new Date().toISOString(),
      config: await store.getConfig(),
      status: await store.listStatus(),
    };
    const date = new Date().toISOString().slice(0, 10);
    return reply
      .header('Content-Disposition', `attachment; filename="enterpage-export-${date}.json"`)
      .send(payload);
  });

  app.post('/api/admin/import', { bodyLimit: 5 * 1024 * 1024 }, async (req, reply) => {
    const parsed = exportSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Keine gültige enterpage-Exportdatei' });
    const config = siteConfigSchema.parse(parsed.data.config);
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
    const current = await store.getConfig();
    // Logo files are not part of the export, so keep the flags of this instance.
    const saved = await store.saveConfig(
      { ...config, branding: { ...config.branding, hasLogoLight: current.branding.hasLogoLight, hasLogoDark: current.branding.hasLogoDark } },
      by(req),
      { ignoreRevision: true },
    );
    await store.replaceStatus(status);
    req.log.info({ by: by(req), categories: saved.categories.length, status: status.length }, 'Konfiguration importiert');
    return { config: saved, statusCount: status.length };
  });
}
