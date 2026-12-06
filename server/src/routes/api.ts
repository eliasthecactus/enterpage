import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { activeStatus, type HomeData, type PublicConfig, type PublicStatus, type SiteConfig, type StatusMessage } from '../../../shared/schema.js';
import { visibleFor } from '../ip.js';
import type { Store } from '../store.js';
import type { Storage } from '../storage/types.js';

export const ASSET_NAMES = ['logo-light', 'logo-dark'] as const;

/** Release version: set by the image build (ENTERPAGE_VERSION) or written into package.json by the release workflow. */
function appVersion(): string {
  if (process.env.ENTERPAGE_VERSION) return process.env.ENTERPAGE_VERSION;
  try {
    return JSON.parse(readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')).version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Leaves out who changed what: the start page is public.
 * Categories and links limited to other IP ranges are removed, as are categories that are empty only because
 * of their links' ranges. The ranges themselves stay on the server.
 */
function publicConfig({ updatedAt: _a, updatedBy: _b, ...config }: SiteConfig, ip: string): PublicConfig {
  const categories = config.categories
    .filter((cat) => visibleFor(cat, ip))
    .map((cat) => {
      const links = cat.links.filter((link) => visibleFor(link, ip)).map((link) => ({ ...link, includeRanges: [], excludeRanges: [] }));
      return { cat: { ...cat, links, includeRanges: [], excludeRanges: [] }, emptied: links.length === 0 && cat.links.length > 0 };
    })
    .filter((x) => !x.emptied)
    .map((x) => x.cat);
  return { ...config, categories };
}

function publicStatus(list: StatusMessage[]): PublicStatus[] {
  return activeStatus(list).map(({ createdBy: _c, updatedBy: _u, ...m }) => m);
}

/** Public, read-only endpoints for the start page. No cookies, no login. */
export async function apiRoutes(app: FastifyInstance, opts: { store: Store; storage: Storage }) {
  const { store, storage } = opts;
  const version = appVersion();

  // The version lets the updater confirm that the new release is the one actually running.
  app.get('/healthz', async (_req, reply) => {
    try {
      await storage.ping();
      return { ok: true, version };
    } catch (err) {
      app.log.error({ err }, 'Health-Check: Speicher nicht erreichbar');
      return reply.code(503).send({ ok: false });
    }
  });

  app.get('/api/public/home', async (req, reply): Promise<HomeData> => {
    const [config, status] = await Promise.all([store.getConfig(), store.listStatus()]);
    // The answer depends on the client IP, so shared caches must not keep it.
    reply.header('Cache-Control', 'private, no-cache');
    return { config: publicConfig(config, req.ip), status: publicStatus(status) };
  });

  app.get('/api/public/status', async (_req, reply) => {
    reply.header('Cache-Control', 'no-cache');
    return { status: publicStatus(await store.listStatus()) };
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
}
