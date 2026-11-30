import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Env } from '../env.js';
import { verifyLocal } from '../auth/local.js';
import type { OidcProvider } from '../auth/oidc.js';
import { currentUser, safeReturnTo } from '../auth/session.js';

const PENDING_MAX_AGE_MS = 10 * 60 * 1000;

export async function authRoutes(app: FastifyInstance, opts: { env: Env; oidc: OidcProvider | null }) {
  const { env, oidc } = opts;

  app.get('/auth/login', async (req, reply) => {
    if (!oidc) return reply.redirect('/login');
    const returnTo = safeReturnTo((req.query as Record<string, unknown>).returnTo);
    const start = await oidc.startLogin();
    req.session.set('oidc', {
      verifier: start.verifier,
      state: start.state,
      nonce: start.nonce,
      returnTo,
      createdAt: Date.now(),
    });
    return reply.redirect(start.url);
  });

  app.get('/auth/callback', async (req, reply) => {
    if (!oidc) return reply.redirect('/login');
    const pending = req.session.get('oidc');
    req.session.set('oidc', undefined);
    const query = req.query as Record<string, string | undefined>;

    if (query.error) {
      req.log.warn({ error: query.error, description: query.error_description }, 'SSO-Fehler vom Identity Provider');
      return reply.redirect(`/login?error=${encodeURIComponent('sso')}`);
    }
    if (!pending || Date.now() - pending.createdAt > PENDING_MAX_AGE_MS) {
      // Typical cause: the login tab was left open too long. Start over.
      return reply.redirect('/auth/login');
    }

    try {
      const callbackUrl = new URL(req.url, env.PUBLIC_URL);
      const { user, idToken } = await oidc.finishLogin(callbackUrl, pending);
      req.session.regenerate();
      req.session.set('user', user);
      if (env.SSO_LOGOUT && idToken) req.session.set('idToken', idToken);
      req.log.info({ user: user.id, admin: user.isAdmin }, 'SSO-Anmeldung');
      return reply.redirect(pending.returnTo);
    } catch (err) {
      req.log.error({ err }, 'SSO-Anmeldung fehlgeschlagen');
      return reply.redirect(`/login?error=${encodeURIComponent('sso')}`);
    }
  });

  const localBody = z.object({
    username: z.string().min(1).max(200),
    password: z.string().min(1).max(500),
  });

  app.post(
    '/auth/local',
    { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } },
    async (req, reply) => {
      if (env.localAccounts.length === 0) return reply.code(404).send({ error: 'Lokale Anmeldung ist deaktiviert' });
      const body = localBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: 'Benutzername und Passwort angeben' });
      const user = verifyLocal(env.localAccounts, body.data.username, body.data.password);
      if (!user) {
        req.log.warn({ username: body.data.username }, 'Lokale Anmeldung fehlgeschlagen');
        return reply.code(401).send({ error: 'Benutzername oder Passwort falsch' });
      }
      req.session.regenerate();
      req.session.set('user', user);
      req.log.info({ user: user.id, admin: user.isAdmin }, 'Lokale Anmeldung');
      return { ok: true, user };
    },
  );

  app.post('/auth/logout', async (req) => {
    const user = currentUser(req);
    const idToken = req.session.get('idToken');
    req.session.delete();
    let redirect = '/login?loggedOut=1';
    if (user?.method === 'sso' && oidc && env.SSO_LOGOUT) {
      redirect = (await oidc.logoutUrl(idToken).catch(() => null)) ?? redirect;
    }
    return { ok: true, redirect };
  });
}
