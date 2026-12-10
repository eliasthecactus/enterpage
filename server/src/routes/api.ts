import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { activeStatus, type HomeData, type PublicConfig, type PublicStatus, type SiteConfig, type StatusMessage } from '../../../shared/schema.js';
import { matchLinks } from '../../../shared/search.js';
import type { Env } from '../env.js';
import { iconKey, isIconId } from '../icons.js';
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

const xml = (s: string) =>
  s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);

/** Public, read-only endpoints for the start page. No cookies, no login. */
export async function apiRoutes(app: FastifyInstance, opts: { env: Env; store: Store; storage: Storage }) {
  const { env, store, storage } = opts;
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

  // Lets browsers add the start page as a search engine (OpenSearch, used by Edge, Chrome, Firefox).
  // Always the main address: the Host header behind a proxy may be an internal name like "app:8080".
  app.get('/opensearch.xml', async (_req, reply) => {
    const base = env.PUBLIC_URL;
    const { branding } = await store.getConfig();
    const name = (branding.pageTitle || branding.title || 'enterpage').slice(0, 16);
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/" xmlns:moz="http://www.mozilla.org/2006/browser/search/">
  <ShortName>${xml(name)}</ShortName>
  <Description>${xml(branding.title || name)}</Description>
  <InputEncoding>UTF-8</InputEncoding>
  <Image width="16" height="16" type="image/svg+xml">${xml(base)}/favicon.svg</Image>
  <Url type="text/html" method="get" template="${xml(base)}/?q={searchTerms}"/>
  <Url type="application/x-suggestions+json" method="get" template="${xml(base)}/api/public/suggest?q={searchTerms}"/>
  <moz:SearchForm>${xml(base)}/</moz:SearchForm>
</OpenSearchDescription>
`;
    return reply.header('Cache-Control', 'no-cache').type('application/opensearchdescription+xml; charset=utf-8').send(body);
  });

  // Suggestions for the browser's address bar: matching link titles for this client's IP.
  // Picking one searches for the title, and the start page then opens that link directly.
  app.get('/api/public/suggest', async (req, reply) => {
    const raw = (req.query as { q?: unknown }).q;
    const q = typeof raw === 'string' ? raw.slice(0, 200) : '';
    const config = publicConfig(await store.getConfig(), req.ip);
    const links = config.categories.flatMap((c) => c.links.map((l) => ({ ...l, category: c.title })));
    const hits = matchLinks(links, q, 8);
    reply.header('Cache-Control', 'private, no-cache').type('application/x-suggestions+json; charset=utf-8');
    return [q, hits.map((l) => l.title), hits.map((l) => l.description), hits.map((l) => l.url)];
  });

  app.get('/api/public/status', async (_req, reply) => {
    reply.header('Cache-Control', 'no-cache');
    return { status: publicStatus(await store.listStatus()) };
  });

  // Own link and category icons. The id is the content hash, so the answer never changes.
  app.get('/api/public/icons/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isIconId(id)) return reply.code(404).send();
    const blob = await storage.getBlob(iconKey(id));
    if (!blob) return reply.code(404).send();
    return reply
      .header('Content-Type', blob.contentType)
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .send(blob.data);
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
