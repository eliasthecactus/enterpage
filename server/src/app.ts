import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import Fastify, { type FastifyReply, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import secureSession from '@fastify/secure-session';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import type { Env } from './env.js';
import { ipAllowed } from './ip.js';
import { adminAuthRoutes, adminRoutes } from './routes/admin.js';
import { apiRoutes } from './routes/api.js';
import { NotFound, RevisionConflict, Store } from './store.js';
import { ConflictError, type Storage } from './storage/types.js';

/** True when the Origin header names the host the request was sent to. */
function sameHost(origin: string, host: string | undefined): boolean {
  if (!host) return false;
  try {
    return new URL(origin).host === new URL(`http://${host}`).host;
  } catch {
    return false;
  }
}

/** Everything that belongs to the admin area: the page and its API. */
const isAdminPath = (url: string) => url === '/admin' || url.startsWith('/admin/') || url.startsWith('/api/admin');

export async function buildApp(env: Env, storage: Storage, logger: FastifyServerOptions['logger'] = true) {
  const app = Fastify({
    logger,
    // Only trust X-Forwarded-For from as many proxies as configured, otherwise clients could fake their IP.
    // Same as proxy-addr's hop count: trust the n closest hops, ignore anything further out.
    trustProxy: env.TRUST_PROXY > 0 ? (_addr: string, hop: number) => hop < env.TRUST_PROXY : false,
    bodyLimit: 1024 * 1024,
  });

  await storage.init();
  const store = new Store(storage, env.CACHE_TTL_SECONDS * 1000);
  const https = env.PUBLIC_URL.startsWith('https://');
  const publicOrigin = new URL(env.PUBLIC_URL).origin;

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        // Link icons can be any https image (incl. the target's favicon).
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        // Off: the page may also be opened over plain http (e.g. http://<ip>:8080), where
        // upgrading would break every asset. All own assets are relative anyway.
        upgradeInsecureRequests: null,
      },
    },
    hsts: https ? undefined : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    crossOriginEmbedderPolicy: false,
  });

  await app.register(rateLimit, { global: false });

  // Behind a reverse proxy without TRUST_PROXY every visitor has the proxy's IP, so IP ranges never match.
  // Say so once in the log, it's the most common setup mistake.
  if (env.TRUST_PROXY === 0) {
    let warned = false;
    app.addHook('onRequest', async (req) => {
      if (warned || !req.headers['x-forwarded-for']) return;
      warned = true;
      req.log.warn(
        { proxyIp: req.ip, forwardedFor: req.headers['x-forwarded-for'] },
        'X-Forwarded-For erhalten, aber TRUST_PROXY=0: Alle Anfragen erscheinen mit der IP des Proxys. Hinter einem Reverse Proxy TRUST_PROXY=1 setzen.',
      );
    });
  }

  // Admin area: only from allowed networks. Others get a plain 404, as if it did not exist.
  app.addHook('onRequest', async (req, reply) => {
    const url = req.url.split('?')[0];
    if (!isAdminPath(url)) return;
    const ranges = env.envAllowedRanges ?? (await store.getAccess()).allowedRanges;
    if (!ipAllowed(ranges, req.ip)) {
      req.log.warn({ ip: req.ip, url }, 'Admin-Zugriff von nicht erlaubter IP-Adresse');
      return reply.code(404).send({ error: 'Nicht gefunden' });
    }
  });

  // CSRF: state-changing requests from a browser must come from our own origin.
  // "Own" is PUBLIC_URL or the address the page was opened under (Host header), so the page
  // also works via IP or a second DNS name. A foreign site can't set the victim's Host header.
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    const origin = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    if (site === 'same-origin' || site === 'none') return;
    if (origin && origin !== publicOrigin && !sameHost(origin, req.host)) {
      req.log.warn({ origin }, 'Request mit fremder Origin abgelehnt');
      return reply.code(403).send({ error: 'Ungültige Herkunft der Anfrage' });
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: 'Ungültige Eingabe',
        issues: err.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message })),
      });
    }
    if (err instanceof RevisionConflict || err instanceof ConflictError) {
      return reply.code(409).send({ error: err.message });
    }
    if (err instanceof NotFound) return reply.code(404).send({ error: err.message });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ error: (err as Error).message });
    }
    req.log.error({ err }, 'Unerwarteter Fehler');
    return reply.code(500).send({ error: 'Interner Fehler' });
  });

  await app.register(apiRoutes, { env, store, storage });

  if (env.admin) {
    // The session cookie exists only for the admin. The start page sets no cookies.
    await app.register(secureSession, {
      key: createHash('sha256').update(env.SESSION_SECRET ?? randomBytes(32)).digest(),
      cookieName: 'enterpage_admin',
      expiry: Math.round(env.SESSION_MAX_AGE_HOURS * 3600),
      cookie: {
        path: '/api/admin',
        httpOnly: true,
        // https PUBLIC_URL: always Secure, so the admin login needs https.
        // http PUBLIC_URL: Secure whenever the request itself came over https.
        secure: https ? true : 'auto',
        sameSite: 'strict',
        maxAge: Math.round(env.SESSION_MAX_AGE_HOURS * 3600),
      },
    });
    await app.register(adminAuthRoutes, { env });
    await app.register(adminRoutes, { env, store, storage });
  }

  // ---------- frontend ----------
  const webDir = path.resolve(env.WEB_DIR);
  const indexFile = path.join(webDir, 'index.html');
  const hasWeb = existsSync(indexFile);
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: webDir,
      index: false,
      wildcard: true,
      setHeaders(res, filePath) {
        res.header(
          'Cache-Control',
          filePath.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });
  } else {
    app.log.warn(`Kein Frontend unter ${webDir} gefunden (im Dev-Modus liefert Vite das Frontend aus)`);
  }

  /** SPA entry: index.html for every page route (/ and /admin). */
  const serveApp = async (req: FastifyRequest, reply: FastifyReply) => {
    const url = req.url.split('?')[0];
    if (req.method !== 'GET' || url.startsWith('/api/') || path.extname(url)) {
      return reply.code(404).send({ error: 'Nicht gefunden' });
    }
    if (!hasWeb) return reply.code(404).send({ error: 'Frontend nicht gebaut' });
    return reply.header('Cache-Control', 'no-cache').type('text/html').send(await readFile(indexFile));
  };

  // "/" needs its own route: the static plugin would answer the directory with 403.
  app.get('/', serveApp);
  app.setNotFoundHandler(serveApp);

  return app;
}
