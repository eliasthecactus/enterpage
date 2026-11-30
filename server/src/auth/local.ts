import { createHash, timingSafeEqual } from 'node:crypto';
import type { LocalAccount } from '../env.js';
import type { SessionUser } from '../../../shared/schema.js';

const digest = (v: string) => createHash('sha256').update(v, 'utf8').digest();

/** Compares in constant time; hashing first makes inputs of different length comparable. */
const safeEqual = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export function verifyLocal(accounts: LocalAccount[], username: string, password: string): SessionUser | null {
  let match: LocalAccount | null = null;
  // Check every account so the response time does not reveal which usernames exist.
  for (const acc of accounts) {
    const userOk = safeEqual(acc.username.toLowerCase(), username.trim().toLowerCase());
    const passOk = safeEqual(acc.password, password);
    if (userOk && passOk) match = acc;
  }
  if (!match) return null;
  return {
    id: `local:${match.username.toLowerCase()}`,
    name: match.username,
    firstName: match.username,
    email: '',
    isAdmin: match.isAdmin,
    method: 'local',
  };
}
