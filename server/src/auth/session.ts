import type { FastifyReply, FastifyRequest } from 'fastify';
import type { SessionUser } from '../../../shared/schema.js';

export interface OidcPending {
  verifier: string;
  state: string;
  nonce: string;
  returnTo: string;
  createdAt: number;
}

declare module '@fastify/secure-session' {
  interface SessionData {
    user: SessionUser;
    oidc: OidcPending;
    /** ID token, only kept when SSO logout is enabled (needed as id_token_hint). */
    idToken: string;
  }
}

export function currentUser(req: FastifyRequest): SessionUser | undefined {
  return req.session.get('user');
}

export async function requireUser(req: FastifyRequest, reply: FastifyReply) {
  if (!currentUser(req)) {
    return reply.code(401).send({ error: 'Nicht angemeldet' });
  }
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  const user = currentUser(req);
  if (!user) return reply.code(401).send({ error: 'Nicht angemeldet' });
  if (!user.isAdmin) return reply.code(403).send({ error: 'Keine Berechtigung' });
}

/** Only same-site relative paths, so the login can't be abused as an open redirect. */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return '/';
  }
  if (value.startsWith('/auth/') || value.startsWith('/api/')) return '/';
  return value.slice(0, 500);
}
