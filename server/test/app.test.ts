import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/env.js';
import { FileStorage } from '../src/storage/file.js';
import { activeStatus, type StatusMessage } from '../../shared/schema.js';

const ADMIN = { username: 'admin', password: 'admin-password-123' };
const USER = { username: 'user', password: 'user-password-1234' };

let app: FastifyInstance;
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'enterpage-test-'));
  const env = loadEnv({
    SESSION_SECRET: 'x'.repeat(40),
    LOCAL_ADMIN_USERNAME: ADMIN.username,
    LOCAL_ADMIN_PASSWORD: ADMIN.password,
    LOCAL_USER_USERNAME: USER.username,
    LOCAL_USER_PASSWORD: USER.password,
    DATA_DIR: dir,
    CACHE_TTL_SECONDS: '0',
    WEB_DIR: path.join(dir, 'no-web'),
  });
  app = await buildApp(env, new FileStorage(dir), false);
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

const sessions = new Map<string, { cookie: string }>();

/** Logs in once per account and reuses the cookie (login is rate limited to 10 per 15 min). */
async function login(creds: { username: string; password: string }) {
  const cached = sessions.get(creds.username);
  if (cached) return { ...cached };
  const res = await app.inject({ method: 'POST', url: '/auth/local', payload: creds });
  expect(res.statusCode).toBe(200);
  const cookie = res.cookies.find((c) => c.name === 'enterpage_session');
  expect(cookie).toBeDefined();
  const headers = { cookie: `enterpage_session=${encodeURIComponent(cookie!.value)}` };
  sessions.set(creds.username, headers);
  return { ...headers };
}

describe('env', () => {
  it('verlangt mindestens eine Login-Methode', () => {
    expect(() => loadEnv({ SESSION_SECRET: 'x'.repeat(40) })).toThrow(/Login-Methode/);
  });
  it('lehnt kurze lokale Passwörter ab', () => {
    expect(() =>
      loadEnv({ SESSION_SECRET: 'x'.repeat(40), LOCAL_USER_USERNAME: 'a', LOCAL_USER_PASSWORD: 'kurz' }),
    ).toThrow(/12 Zeichen/);
  });
});

describe('auth', () => {
  it('liefert Login-Infos öffentlich', async () => {
    const res = await app.inject('/api/public/login-info');
    expect(res.json()).toMatchObject({ sso: false, local: true, title: 'enterpage' });
  });

  it('begrenzt Login-Versuche', async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) {
      last = (await app.inject({ method: 'POST', url: '/auth/local', remoteAddress: '10.9.9.9', payload: { username: 'x', password: 'y' } })).statusCode;
    }
    expect(last).toBe(429);
  });

  it('blockt API ohne Session', async () => {
    expect((await app.inject('/api/bootstrap')).statusCode).toBe(401);
  });

  it('lehnt falsches Passwort ab', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/local', payload: { username: 'admin', password: 'falsch' } });
    expect(res.statusCode).toBe(401);
  });

  it('Benutzer sieht Startseite, aber nicht den Admin', async () => {
    const headers = await login(USER);
    const boot = await app.inject({ url: '/api/bootstrap', headers });
    expect(boot.statusCode).toBe(200);
    expect(boot.json().user).toMatchObject({ name: 'user', isAdmin: false, method: 'local' });
    expect(boot.json().config.categories.length).toBeGreaterThan(0);
    expect((await app.inject({ url: '/api/admin/config', headers })).statusCode).toBe(403);
  });

  it('blockt schreibende Requests mit fremder Origin', async () => {
    const headers = { ...(await login(USER)), origin: 'https://evil.example' };
    const res = await app.inject({ method: 'PUT', url: '/api/prefs', headers, payload: {} });
    expect(res.statusCode).toBe(403);
  });
});

describe('admin', () => {
  it('speichert Konfiguration mit Revisionsprüfung', async () => {
    const headers = await login(ADMIN);
    const { config } = (await app.inject({ url: '/api/admin/config', headers })).json();
    config.branding.title = 'Firmenstart';
    const ok = await app.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().config).toMatchObject({ revision: config.revision + 1, updatedBy: 'admin' });

    // Saving again with the old revision must conflict.
    const stale = await app.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    expect(stale.statusCode).toBe(409);
  });

  it('lehnt javascript:-Links ab', async () => {
    const headers = await login(ADMIN);
    const { config } = (await app.inject({ url: '/api/admin/config', headers })).json();
    config.categories[0].links[0].url = 'javascript:alert(1)';
    const res = await app.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    expect(res.statusCode).toBe(400);
  });

  it('verwaltet Statusmeldungen, Störungen sind nie wegklickbar', async () => {
    const headers = await login(ADMIN);
    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/status',
      headers,
      payload: { severity: 'outage', title: 'ERP nicht erreichbar', dismissible: true },
    });
    expect(created.statusCode).toBe(201);
    const msg = created.json().status;
    expect(msg.dismissible).toBe(false);

    const user = await login(USER);
    const status = (await app.inject({ url: '/api/status', headers: user })).json().status;
    expect(status.map((s: StatusMessage) => s.id)).toContain(msg.id);

    const del = await app.inject({ method: 'DELETE', url: `/api/admin/status/${msg.id}`, headers });
    expect(del.statusCode).toBe(204);
  });

  it('nimmt nur echte Bilder als Logo an', async () => {
    const headers = await login(ADMIN);
    const bad = await app.inject({
      method: 'PUT',
      url: '/api/admin/assets/logo-light',
      headers: { ...headers, 'content-type': 'image/png' },
      payload: Buffer.from('kein bild'),
    });
    expect(bad.statusCode).toBe(415);

    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';
    const ok = await app.inject({
      method: 'PUT',
      url: '/api/admin/assets/logo-light',
      headers: { ...headers, 'content-type': 'image/svg+xml' },
      payload: svg,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().config.branding.hasLogoLight).toBe(true);
    const asset = await app.inject('/api/public/assets/logo-light');
    expect(asset.headers['content-type']).toBe('image/svg+xml');
  });

  it('exportiert und importiert', async () => {
    const headers = await login(ADMIN);
    const exported = (await app.inject({ url: '/api/admin/export', headers })).json();
    exported.config.branding.title = 'Importiert';
    const res = await app.inject({ method: 'POST', url: '/api/admin/import', headers, payload: exported });
    expect(res.statusCode).toBe(200);
    expect(res.json().config.branding.title).toBe('Importiert');
  });
});

describe('prefs', () => {
  it('speichert Präferenzen pro Benutzer', async () => {
    const headers = await login(USER);
    const prefs = { favorites: ['erp'], personalLinks: [{ id: 'p1', title: 'Wetter', url: 'https://meteoschweiz.admin.ch' }] };
    expect((await app.inject({ method: 'PUT', url: '/api/prefs', headers, payload: prefs })).statusCode).toBe(200);
    const boot = (await app.inject({ url: '/api/bootstrap', headers })).json();
    expect(boot.prefs.favorites).toEqual(['erp']);

    const adminBoot = (await app.inject({ url: '/api/bootstrap', headers: await login(ADMIN) })).json();
    expect(adminBoot.prefs.favorites).toEqual([]);
  });
});

describe('activeStatus', () => {
  const base = { body: '', service: '', pinned: false, dismissible: true, createdBy: 'x', updatedBy: 'x', updatedAt: '' };
  const now = Date.parse('2026-11-30T12:00:00Z');
  const list: StatusMessage[] = [
    { ...base, id: 'past', severity: 'info', title: 'a', startsAt: null, endsAt: '2026-11-30T11:00:00Z', createdAt: '2026-11-29T00:00:00Z' },
    { ...base, id: 'future', severity: 'info', title: 'b', startsAt: '2026-11-30T13:00:00Z', endsAt: null, createdAt: '2026-11-29T00:00:00Z' },
    { ...base, id: 'info', severity: 'info', title: 'c', startsAt: null, endsAt: null, createdAt: '2026-11-30T00:00:00Z' },
    { ...base, id: 'outage', severity: 'outage', title: 'd', startsAt: null, endsAt: null, createdAt: '2026-11-28T00:00:00Z' },
  ];
  it('filtert nach Zeitfenster und sortiert nach Schweregrad', () => {
    expect(activeStatus(list, now).map((m) => m.id)).toEqual(['outage', 'info']);
  });
});
