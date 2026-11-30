import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

declare module '@fastify/secure-session' {
  interface SessionData {
    admin: { username: string; at: number };
  }
}

const digest = (v: string) => createHash('sha256').update(v, 'utf8').digest();

/** Constant time; hashing first makes inputs of different length comparable. */
const safeEqual = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export function verifyAdmin(account: { username: string; password: string }, username: string, password: string): boolean {
  // Both checks always run, so the response time does not reveal whether the username was right.
  const userOk = safeEqual(account.username.toLowerCase(), username.trim().toLowerCase());
  const passOk = safeEqual(account.password, password);
  return userOk && passOk;
}

export function currentAdmin(req: FastifyRequest): string | undefined {
  return req.session.get('admin')?.username;
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  if (!currentAdmin(req)) return reply.code(401).send({ error: 'Nicht angemeldet' });
}
