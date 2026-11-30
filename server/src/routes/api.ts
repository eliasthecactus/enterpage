import type { FastifyInstance } from 'fastify';
import { activeStatus, type Bootstrap, type LoginInfo } from '../../../shared/schema.js';
import type { Env } from '../env.js';
import { currentUser, requireUser } from '../auth/session.js';
import type { Store } from '../store.js';
import type { Storage } from '../storage/types.js';

export const ASSET_NAMES = ['logo-light', 'logo-dark'] as const;

export async function apiRoutes(app: FastifyInstance, opts: { env: Env; store: Store; storage: Storage }) {
  const { env, store, storage } = opts;

  app.get('/healthz', async (_req, reply) => {
    try {
      await storage.ping();
      return { ok: true };
    } catch (err) {
      app.log.error({ err }, 'Health-Check: Speicher nicht erreichbar');
      return reply.code(503).send({ ok: false });
    }
  });

  app.get('/api/public/login-info', async (): Promise<LoginInfo> => {
    const { branding } = await store.getConfig();
    return {
      title: branding.title,
      subtitle: branding.subtitle,
      accentColor: branding.accentColor,
      hasLogoLight: branding.hasLogoLight,
      hasLogoDark: branding.hasLogoDark,
      sso: env.ssoEnabled,
      local: env.localAccounts.length > 0,
    };
  });

  app.get('/api/public/assets/:name', async (req, reply) => {
    const { name } = req.params as { name: string };
    if (!(ASSET_NAMES as readonly string[]).includes(name)) return reply.code(404).send();
    const blob = await storage.getBlob(`assets/${name}`);
    if (!blob) return reply.code(404).send();
    const etag = `"${blob.etag.replace(/"/g, '')}"`;
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    return reply
      .header('Content-Type', blob.contentType)
      .header('ETag', etag)
      .header('Cache-Control', 'public, max-age=300')
      // SVGs may contain scripts. They only run when opened directly, and this CSP blocks them there too.
      .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:")
      .send(blob.data);
  });

  app.get('/api/bootstrap', { preHandler: requireUser }, async (req): Promise<Bootstrap> => {
    const user = currentUser(req)!;
    req.session.touch();
    const [config, status, prefs] = await Promise.all([
      store.getConfig(),
      store.listStatus(),
      store.getPrefs(user.id),
    ]);
    return { user, config, status: activeStatus(status), prefs };
  });

  app.get('/api/status', { preHandler: requireUser }, async () => {
    return { status: activeStatus(await store.listStatus()) };
  });

  app.put('/api/prefs', { preHandler: requireUser }, async (req) => {
    const user = currentUser(req)!;
    return { prefs: await store.savePrefs(user.id, req.body) };
  });
}
