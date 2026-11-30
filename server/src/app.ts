import { createHash } from 'node:crypto';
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
import { OidcProvider } from './auth/oidc.js';
import { currentUser } from './auth/session.js';
import { adminRoutes } from './routes/admin.js';
import { apiRoutes } from './routes/api.js';
import { authRoutes } from './routes/auth.js';
import { NotFound, RevisionConflict, Store } from './store.js';
import { ConflictError, type Storage } from './storage/types.js';

export async function buildApp(env: Env, storage: Storage, logger: FastifyServerOptions['logger'] = true) {
  const app = Fastify({
    logger,
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });

  await storage.init();
  const store = new Store(storage, env.CACHE_TTL_SECONDS * 1000);
  const oidc = env.ssoEnabled ? new OidcProvider(env) : null;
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
        upgradeInsecureRequests: https ? [] : null,
      },
    },
    hsts: https ? undefined : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    crossOriginEmbedderPolicy: false,
  });

  await app.register(rateLimit, { global: false });

  await app.register(secureSession, {
    // Derive a 32-byte key from the secret, so any long random string works.
    key: createHash('sha256').update(env.SESSION_SECRET).digest(),
    cookieName: 'enterpage_session',
    expiry: Math.round(env.SESSION_MAX_AGE_HOURS * 3600),
    cookie: {
      path: '/',
      httpOnly: true,
      secure: https,
      sameSite: 'lax',
      maxAge: Math.round(env.SESSION_MAX_AGE_HOURS * 3600),
    },
  });

  // CSRF: state-changing requests from a browser must come from our own origin.
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
    const origin = req.headers.origin;
    const site = req.headers['sec-fetch-site'];
    if (site === 'same-origin' || site === 'none') return;
    if (origin && origin !== publicOrigin) {
      req.log.warn({ origin }, 'Request mit fremder Origin abgelehnt');
      return reply.code(403).send({ error: 'Ungültige Herkunft der Anfrage' });
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: 'Ungültige Eingabe',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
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
  await app.register(authRoutes, { env, oidc });
  await app.register(adminRoutes, { store, storage });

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

  const onlySso = env.ssoEnabled && env.localAccounts.length === 0;

  /** SPA entry: index.html for every page route (/, /admin, /login, ...). */
  const serveApp = async (req: FastifyRequest, reply: FastifyReply) => {
    const url = req.url.split('?')[0];
    if (req.method !== 'GET' || url.startsWith('/api/') || url.startsWith('/auth/') || path.extname(url)) {
      return reply.code(404).send({ error: 'Nicht gefunden' });
    }
    // Seamless SSO: in Edge with a work account this signs in without any click.
    if (onlySso && !currentUser(req) && url !== '/login') {
      return reply.redirect(`/auth/login?returnTo=${encodeURIComponent(req.url)}`);
    }
    if (!hasWeb) return reply.code(404).send({ error: 'Frontend nicht gebaut' });
    return reply.header('Cache-Control', 'no-cache').type('text/html').send(await readFile(indexFile));
  };

  // "/" needs its own route: the static plugin would answer the directory with 403.
  app.get('/', serveApp);
  app.setNotFoundHandler(serveApp);

  return app;
}
