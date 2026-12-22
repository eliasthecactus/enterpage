import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/env.js';
import { ipAllowed } from '../src/ip.js';
import { FileStorage } from '../src/storage/file.js';
import { activeStatus, repairPrefs, type StatusMessage } from '../../shared/schema.js';
import { exactLink, matchLinks } from '../../shared/search.js';

const ADMIN = { username: 'admin', password: 'admin-password-123' };
const SECRET = 'x'.repeat(40);

const dirs: string[] = [];
const apps: FastifyInstance[] = [];

async function makeApp(extra: Record<string, string> = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'enterpage-test-'));
  dirs.push(dir);
  const env = loadEnv({
    ADMIN_USERNAME: ADMIN.username,
    ADMIN_PASSWORD: ADMIN.password,
    SESSION_SECRET: SECRET,
    DATA_DIR: dir,
    CACHE_TTL_SECONDS: '0',
    WEB_DIR: path.join(dir, 'no-web'),
    ...extra,
  });
  const app = await buildApp(env, new FileStorage(dir), false);
  apps.push(app);
  return app;
}

let app: FastifyInstance;
let adminHeaders: { cookie: string } | null = null;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await Promise.all(apps.map((a) => a.close()));
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
});

/** Logs in once and reuses the cookie (login is rate limited to 10 per 15 min). */
async function login() {
  if (adminHeaders) return { ...adminHeaders };
  const res = await app.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN });
  expect(res.statusCode).toBe(200);
  const cookie = res.cookies.find((c) => c.name === 'enterpage_admin');
  expect(cookie).toBeDefined();
  adminHeaders = { cookie: `enterpage_admin=${encodeURIComponent(cookie!.value)}` };
  return { ...adminHeaders };
}

describe('env', () => {
  it('läuft ohne Admin-Konto', () => {
    expect(loadEnv({}).admin).toBeNull();
  });

  it('verlangt Benutzername und Passwort zusammen', () => {
    expect(() => loadEnv({ ADMIN_USERNAME: 'a', SESSION_SECRET: SECRET })).toThrow(/beide/);
  });

  it('lehnt kurze Passwörter und fehlendes SESSION_SECRET ab', () => {
    expect(() => loadEnv({ ADMIN_USERNAME: 'a', ADMIN_PASSWORD: 'kurz', SESSION_SECRET: SECRET })).toThrow(/12 Zeichen/);
    expect(() => loadEnv({ ADMIN_USERNAME: 'a', ADMIN_PASSWORD: ADMIN.password })).toThrow(/SESSION_SECRET/);
  });

  it('prüft ADMIN_ALLOWED_IPS', () => {
    expect(() => loadEnv({ ADMIN_ALLOWED_IPS: '10.0.0.0/33' })).toThrow(/ADMIN_ALLOWED_IPS/);
    expect(loadEnv({ ADMIN_ALLOWED_IPS: '10.0.0.0/8, 2001:db8::/32' }).envAllowedRanges).toEqual(['10.0.0.0/8', '2001:db8::/32']);
  });
});

describe('ip', () => {
  it('prüft IPv4, IPv6 und IPv4 auf Dual-Stack-Sockets', () => {
    expect(ipAllowed([], '1.2.3.4')).toBe(true);
    expect(ipAllowed(['10.0.0.0/8'], '10.20.30.40')).toBe(true);
    expect(ipAllowed(['10.0.0.0/8'], '::ffff:10.20.30.40')).toBe(true);
    expect(ipAllowed(['10.0.0.0/8'], '11.0.0.1')).toBe(false);
    expect(ipAllowed(['192.168.1.5'], '192.168.1.5')).toBe(true);
    expect(ipAllowed(['2001:db8::/32'], '2001:db8:1::5')).toBe(true);
    expect(ipAllowed(['2001:db8::/32'], '2001:db9::1')).toBe(false);
  });
});

describe('öffentliche Startseite', () => {
  it('liefert Konfiguration ohne Login und ohne Cookie', async () => {
    const res = await app.inject('/api/public/home');
    expect(res.statusCode).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined();
    const body = res.json();
    expect(body.config.categories.length).toBeGreaterThan(0);
    expect(body.config).not.toHaveProperty('updatedBy');
  });

  it('zeigt nur aktive Meldungen und keine Admin-Namen', async () => {
    const headers = await login();
    const future = new Date(Date.now() + 3600_000).toISOString();
    await app.inject({ method: 'POST', url: '/api/admin/status', headers, payload: { severity: 'info', title: 'Aktiv' } });
    await app.inject({ method: 'POST', url: '/api/admin/status', headers, payload: { severity: 'maintenance', title: 'Geplant', startsAt: future } });
    const status = (await app.inject('/api/public/status')).json().status;
    expect(status.map((s: StatusMessage) => s.title)).toEqual(['Aktiv']);
    expect(status[0]).not.toHaveProperty('createdBy');
  });
});

describe('admin', () => {
  it('blockt Admin-API ohne Session', async () => {
    expect((await app.inject('/api/admin/config')).statusCode).toBe(401);
    expect((await app.inject('/api/admin/me')).statusCode).toBe(401);
  });

  it('lehnt falsches Passwort ab', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/admin/login', payload: { ...ADMIN, password: 'falsch-falsch-falsch' } });
    expect(res.statusCode).toBe(401);
  });

  it('begrenzt Login-Versuche', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await app.inject({ method: 'POST', url: '/api/admin/login', payload: { username: 'x', password: 'y' }, remoteAddress: '10.9.9.9' });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes[10]).toBe(429);
  });

  it('blockt schreibende Requests mit fremder Origin', async () => {
    const headers = { ...(await login()), origin: 'https://evil.example' };
    const res = await app.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: {} });
    expect(res.statusCode).toBe(403);
  });

  it('funktioniert auch unter anderer Adresse als PUBLIC_URL', async () => {
    const a = await makeApp({ PUBLIC_URL: 'https://start.example.ch' });
    // Login via IP over http: Origin matches the Host header, so no CSRF block.
    const res = await a.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: ADMIN,
      headers: { host: '192.168.1.50:8080', origin: 'http://192.168.1.50:8080' },
    });
    expect(res.statusCode).toBe(200);
    // A foreign origin stays blocked, even when the Host is ours.
    const evil = await a.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: ADMIN,
      headers: { host: '192.168.1.50:8080', origin: 'http://evil.example' },
    });
    expect(evil.statusCode).toBe(403);
    // No upgrade-insecure-requests, otherwise assets would break over http.
    const page = await a.inject({ url: '/api/public/home', headers: { host: '192.168.1.50:8080' } });
    expect(page.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
  });

  it('setzt das Admin-Cookie bei http-PUBLIC_URL nur über https als Secure', async () => {
    const a = await makeApp({ PUBLIC_URL: 'http://localhost:8080' });
    const plain = await a.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN });
    expect(plain.cookies.find((c) => c.name === 'enterpage_admin')?.secure).toBeFalsy();
    const b = await makeApp({ PUBLIC_URL: 'https://start.example.ch' });
    const tls = await b.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN });
    expect(tls.cookies.find((c) => c.name === 'enterpage_admin')?.secure).toBe(true);
  });

  it('speichert Konfiguration mit Revisionsprüfung', async () => {
    const headers = await login();
    const { config } = (await app.inject({ url: '/api/admin/config', headers })).json();
    config.branding.title = 'Firmenstart';
    const ok = await app.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().config).toMatchObject({ revision: config.revision + 1, updatedBy: 'admin' });
    const stale = await app.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    expect(stale.statusCode).toBe(409);
  });

  it('erlaubt einen leeren Titel (Logo allein)', async () => {
    const headers = await login();
    const { config } = (await app.inject({ url: '/api/admin/config', headers })).json();
    config.branding.title = '';
    const res = await app.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    expect(res.statusCode).toBe(200);
    expect((await app.inject('/api/public/home')).json().config.branding.title).toBe('');
  });

  it('Onboarding ist standardmässig an und abschaltbar', async () => {
    expect((await app.inject('/api/public/home')).json().config.features.onboarding).toBe(true);
    const headers = await login();
    const { config } = (await app.inject({ url: '/api/admin/config', headers })).json();
    config.features.onboarding = false;
    expect((await app.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config })).statusCode).toBe(200);
    expect((await app.inject('/api/public/home')).json().config.features.onboarding).toBe(false);
  });

  it('lehnt javascript:-Links ab', async () => {
    const headers = await login();
    const { config } = (await app.inject({ url: '/api/admin/config', headers })).json();
    config.categories[0].links[0].url = 'javascript:alert(1)';
    const res = await app.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    expect(res.statusCode).toBe(400);
  });

  it('verwaltet Statusmeldungen, Störungen sind nie wegklickbar', async () => {
    const headers = await login();
    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/status',
      headers,
      payload: { severity: 'outage', title: 'ERP nicht erreichbar', dismissible: true },
    });
    expect(created.statusCode).toBe(201);
    const msg = created.json().status;
    expect(msg.dismissible).toBe(false);
    const del = await app.inject({ method: 'DELETE', url: `/api/admin/status/${msg.id}`, headers });
    expect(del.statusCode).toBe(204);
  });

  it('nimmt nur echte Bilder als Logo an', async () => {
    const headers = await login();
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
    expect((await app.inject('/api/public/assets/logo-light')).headers['content-type']).toBe('image/svg+xml');
  });

  it('exportiert und importiert', async () => {
    const headers = await login();
    const exported = (await app.inject({ url: '/api/admin/export', headers })).json();
    exported.config.branding.title = 'Importiert';
    const res = await app.inject({ method: 'POST', url: '/api/admin/import', headers, payload: exported });
    expect(res.statusCode).toBe(200);
    expect(res.json().config.branding.title).toBe('Importiert');
  });
});

describe('Admin-IP-Bereiche', () => {
  it('verhindert, dass man sich selbst aussperrt', async () => {
    const headers = await login();
    const res = await app.inject({ method: 'PUT', url: '/api/admin/access', headers, payload: { allowedRanges: ['10.0.0.0/8'] } });
    expect(res.statusCode).toBe(422);
  });

  it('lehnt ungültige Bereiche ab', async () => {
    const headers = await login();
    const res = await app.inject({ method: 'PUT', url: '/api/admin/access', headers, payload: { allowedRanges: ['10.0.0/8'] } });
    expect(res.statusCode).toBe(400);
  });

  it('sperrt Admin-Seite und Admin-API für andere Netze, die Startseite bleibt offen', async () => {
    const headers = await login();
    const ok = await app.inject({ method: 'PUT', url: '/api/admin/access', headers, payload: { allowedRanges: ['127.0.0.1/32'] } });
    expect(ok.statusCode).toBe(200);
    expect((await app.inject({ url: '/api/admin/access', headers })).json()).toMatchObject({
      allowedRanges: ['127.0.0.1/32'],
      managedByEnv: false,
      clientIp: '127.0.0.1',
    });

    const outside = '192.0.2.10';
    expect((await app.inject({ url: '/api/admin/me', headers, remoteAddress: outside })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN, remoteAddress: outside })).statusCode).toBe(404);
    expect((await app.inject({ url: '/admin', remoteAddress: outside })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/public/home', remoteAddress: outside })).statusCode).toBe(200);

    await app.inject({ method: 'PUT', url: '/api/admin/access', headers, payload: { allowedRanges: [] } });
    expect((await app.inject({ url: '/api/admin/me', headers, remoteAddress: outside })).statusCode).toBe(200);
  });

  it('ADMIN_ALLOWED_IPS hat Vorrang und ist im Adminbereich nicht änderbar', async () => {
    const envApp = await makeApp({ ADMIN_ALLOWED_IPS: '10.0.0.0/8' });
    expect((await envApp.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN })).statusCode).toBe(404);
    const res = await envApp.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN, remoteAddress: '10.1.2.3' });
    expect(res.statusCode).toBe(200);
    const cookie = res.cookies.find((c) => c.name === 'enterpage_admin')!;
    const headers = { cookie: `enterpage_admin=${encodeURIComponent(cookie.value)}` };
    const put = await envApp.inject({ method: 'PUT', url: '/api/admin/access', headers, payload: { allowedRanges: [] }, remoteAddress: '10.1.2.3' });
    expect(put.statusCode).toBe(409);
  });

  it('vertraut X-Forwarded-For nur so weit wie TRUST_PROXY', async () => {
    const proxy = '10.0.0.5';
    const noProxy = await makeApp({ ADMIN_ALLOWED_IPS: '203.0.113.0/24' });
    const spoofed = await noProxy.inject({ url: '/api/admin/me', remoteAddress: proxy, headers: { 'x-forwarded-for': '203.0.113.7' } });
    expect(spoofed.statusCode).toBe(404);

    const oneProxy = await makeApp({ ADMIN_ALLOWED_IPS: '203.0.113.0/24', TRUST_PROXY: '1' });
    const real = await oneProxy.inject({ url: '/api/admin/me', remoteAddress: proxy, headers: { 'x-forwarded-for': '203.0.113.7' } });
    expect(real.statusCode).toBe(401); // reachable, just not logged in
    // A client-supplied value in front of the one the proxy appended is ignored.
    const prepended = await oneProxy.inject({
      url: '/api/admin/me',
      remoteAddress: proxy,
      headers: { 'x-forwarded-for': '203.0.113.7, 198.51.100.1' },
    });
    expect(prepended.statusCode).toBe(404);
  });

  it('ohne Admin-Konto gibt es keine Admin-API', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'enterpage-test-'));
    dirs.push(dir);
    const noAdmin = await buildApp(loadEnv({ DATA_DIR: dir, WEB_DIR: path.join(dir, 'x') }), new FileStorage(dir), false);
    apps.push(noAdmin);
    expect((await noAdmin.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN })).statusCode).toBe(404);
    expect((await noAdmin.inject('/api/public/home')).statusCode).toBe(200);
  });
});

describe('Umgehungen und Sitzungen', () => {
  const outside = { remoteAddress: '203.0.113.9' };

  it('prüft den Adminbereich auch bei kodierten Pfaden', async () => {
    const a = await makeApp({ ADMIN_ALLOWED_IPS: '10.0.0.0/8' });
    for (const url of ['/api/admin/login', '/api/%61dmin/login', '/%61pi/admin/login', '/api/admin/%6cogin', '/api/%61dmin/%']) {
      const res = await a.inject({ method: 'POST', url, payload: ADMIN, ...outside });
      expect(res.statusCode, url).toBeGreaterThanOrEqual(400);
      expect(res.headers['set-cookie'], url).toBeUndefined();
    }
    for (const url of ['/%61dmin', '/api/%61dmin/me', '/api/%61dmin/config']) {
      expect((await a.inject({ url, ...outside })).statusCode, url).toBe(404);
    }
    const inside = await a.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN, remoteAddress: '10.1.2.3' });
    expect(inside.statusCode).toBe(200);
  });

  it('beendet Sitzungen, wenn sich das Passwort ändert', async () => {
    const headers = await login();
    const same = await makeApp();
    expect((await same.inject({ url: '/api/admin/me', headers })).statusCode).toBe(200);
    const changed = await makeApp({ ADMIN_PASSWORD: 'ein-anderes-passwort' });
    expect((await changed.inject({ url: '/api/admin/me', headers })).statusCode).toBe(401);
  });
});

describe('Seitentitel und alte Konfigurationen', () => {
  it('behält "Startseite" als Titel, entfernt aber den alten Standardwert', async () => {
    const a = await makeApp();
    const dir = dirs.at(-1)!;
    const headers = await login();
    const title = async () => (await a.inject('/api/public/home')).json().config.branding.pageTitle;

    const { config } = (await a.inject({ url: '/api/admin/config', headers })).json();
    config.branding.pageTitle = 'Startseite';
    expect((await a.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config })).statusCode).toBe(200);
    expect(await title()).toBe('Startseite');

    // The same file as an old version wrote it, without schemaVersion.
    const file = path.join(dir, 'config.json');
    const { schemaVersion, ...old } = JSON.parse(await readFile(file, 'utf8'));
    expect(schemaVersion).toBe(1);
    await writeFile(file, JSON.stringify(old));
    expect(await title()).toBe('');

    const imported = await a.inject({ method: 'POST', url: '/api/admin/import', headers, payload: { app: 'enterpage', version: 1, config: old } });
    expect(imported.json().config.branding.pageTitle).toBe('');
  });
});

describe('CSP der Startseite', () => {
  it('erlaubt die Prüfung der eigenen Suchmaschine', async () => {
    const web = await mkdtemp(path.join(tmpdir(), 'enterpage-web-'));
    dirs.push(web);
    await writeFile(path.join(web, 'index.html'), '<!doctype html>');
    const a = await makeApp({ WEB_DIR: web });
    const headers = await login();
    const { config } = (await a.inject({ url: '/api/admin/config', headers })).json();
    config.search = { ...config.search, provider: 'custom', urlTemplate: 'http://suche.example.ch:8090/s?q={query}' };
    await a.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    const csp = String((await a.inject('/')).headers['content-security-policy']);
    expect(csp).toMatch(/connect-src 'self' [^;]*https:\/\/www\.google\.com[^;]* http:\/\/suche\.example\.ch:8090(;|$)/);
    expect(String((await a.inject('/api/public/home')).headers['content-security-policy'])).toMatch(/connect-src 'self'(;|$)/);
  });
});

describe('repairPrefs', () => {
  it('verwirft nur ungültige Einträge', () => {
    const good = { id: 'wiki-1', title: 'Wiki', url: 'https://wiki.example.ch' };
    const prefs = repairPrefs({
      name: 'Mia',
      search: 'altavista',
      favorites: ['erp', 'nicht gültig', 'dms'],
      personalLinks: [{ ...good, id: 'x-1', title: '  ' }, good, { ...good, id: 'x-2', url: 'javascript:alert(1)' }],
      layout: { columns: 9 },
    });
    expect(prefs).toMatchObject({ name: 'Mia', search: 'default', favorites: ['erp', 'dms'], personalLinks: [good] });
    expect(prefs?.layout).toBeUndefined();
    expect(repairPrefs({ favorites: Array.from({ length: 150 }, (_, i) => `f${i}`) })?.favorites).toHaveLength(150);
    expect(repairPrefs('kaputt')).toBeNull();
    expect(repairPrefs(null)).toBeNull();
  });
});

describe('Link-Sichtbarkeit nach IP', () => {
  async function setup() {
    const a = await makeApp();
    const res = await a.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN });
    const headers = { cookie: `enterpage_admin=${encodeURIComponent(res.cookies.find((c) => c.name === 'enterpage_admin')!.value)}` };
    const { config } = (await a.inject({ url: '/api/admin/config', headers })).json();
    return { a, headers, config };
  }
  const linkIds = async (a: FastifyInstance, ip: string) => {
    const res = await a.inject({ url: '/api/public/home', remoteAddress: ip });
    expect(res.headers['cache-control']).toContain('private');
    const config = res.json().config;
    return { config, ids: config.categories.flatMap((c: { links: { id: string }[] }) => c.links.map((l) => l.id)) as string[] };
  };

  it('zeigt Links nur in Include-Bereichen und nie in Exclude-Bereichen', async () => {
    const { a, headers, config } = await setup();
    const [erp, dms] = config.categories[0].links;
    erp.includeRanges = ['10.20.0.0/16', '2001:db8::/32'];
    dms.excludeRanges = [' 10.20.5.0/24 ', '10.20.5.0/24'];
    const put = await a.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    expect(put.statusCode).toBe(200);
    // Saved trimmed and without duplicates.
    expect(put.json().config.categories[0].links[1].excludeRanges).toEqual(['10.20.5.0/24']);

    const inside = await linkIds(a, '10.20.1.1');
    expect(inside.ids).toContain('erp');
    expect(inside.ids).toContain('dms');
    // The ranges themselves never reach the start page.
    expect(JSON.stringify(inside.config)).not.toContain('10.20.');

    const excluded = await linkIds(a, '10.20.5.7');
    expect(excluded.ids).toContain('erp');
    expect(excluded.ids).not.toContain('dms');

    const outside = await linkIds(a, '192.168.1.10');
    expect(outside.ids).not.toContain('erp');
    expect(outside.ids).toContain('dms');

    expect((await linkIds(a, '::ffff:10.20.1.1')).ids).toContain('erp');
    expect((await linkIds(a, '2001:db8::1')).ids).toContain('erp');
  });

  it('blendet Kategorien aus, die nur wegen der Bereiche leer sind', async () => {
    const { a, headers, config } = await setup();
    for (const l of config.categories[0].links) l.includeRanges = ['10.0.0.0/8'];
    config.categories.push({ id: 'leer', title: 'Leer', icon: '', links: [] });
    expect((await a.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config })).statusCode).toBe(200);
    const cats = (await linkIds(a, '192.168.1.10')).config.categories.map((c: { id: string }) => c.id);
    expect(cats).not.toContain('business');
    expect(cats).toContain('leer');
    expect((await linkIds(a, '10.1.1.1')).config.categories.map((c: { id: string }) => c.id)).toContain('business');
  });

  it('lehnt ungültige Bereiche mit Feldpfad ab, auch beim Import', async () => {
    const { a, headers, config } = await setup();
    config.categories[1].links[0].excludeRanges = ['10.0.0/8'];
    const res = await a.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    expect(res.statusCode).toBe(400);
    expect(res.json().issues[0].path).toBe('categories.1.links.0.excludeRanges.0');
    const imp = await a.inject({ method: 'POST', url: '/api/admin/import', headers, payload: { app: 'enterpage', version: 1, config, status: [] } });
    expect(imp.statusCode).toBe(400);
  });

  it('gilt auch für ganze Kategorien, zusammen mit den Link-Bereichen', async () => {
    const { a, headers, config } = await setup();
    const business = config.categories[0];
    business.icon = 'lib:building-2';
    business.includeRanges = ['10.0.0.0/8'];
    business.excludeRanges = ['10.9.0.0/16'];
    business.links[0].excludeRanges = ['10.1.1.0/24'];
    const put = await a.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    expect(put.statusCode).toBe(200);
    expect(put.json().config.categories[0].icon).toBe('lib:building-2');

    const cats = async (ip: string) => (await linkIds(a, ip)).config.categories.map((c: { id: string }) => c.id);
    expect(await cats('192.168.1.10')).not.toContain('business');
    expect(await cats('10.9.1.1')).not.toContain('business');
    const inside = await linkIds(a, '10.2.2.2');
    expect(inside.ids).toContain('erp');
    expect(inside.config.categories[0]).toMatchObject({ id: 'business', includeRanges: [], excludeRanges: [] });
    expect((await linkIds(a, '10.1.1.5')).ids).not.toContain('erp');

    business.includeRanges = ['kein-bereich'];
    const bad = await a.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: { ...config, revision: put.json().config.revision } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().issues[0].path).toBe('categories.0.includeRanges.0');
  });

  it('hinter einem Proxy: filtert mit TRUST_PROXY nach der echten IP, sonst Warnung im Adminbereich', async () => {
    const proxy = { remoteAddress: '172.18.0.2', headers: { 'x-forwarded-for': '192.168.50.23' } };
    for (const trust of ['0', '1']) {
      const a = await makeApp({ TRUST_PROXY: trust });
      const login = await a.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN, ...proxy });
      const cookie = `enterpage_admin=${encodeURIComponent(login.cookies.find((c) => c.name === 'enterpage_admin')!.value)}`;
      const headers = { ...proxy.headers, cookie };
      const { config } = (await a.inject({ url: '/api/admin/config', headers, remoteAddress: proxy.remoteAddress })).json();
      config.categories[0].includeRanges = ['192.168.50.0/24'];
      await a.inject({ method: 'PUT', url: '/api/admin/config', headers, remoteAddress: proxy.remoteAddress, payload: config });

      const home = (await a.inject({ url: '/api/public/home', ...proxy })).json();
      const access = (await a.inject({ url: '/api/admin/access', headers, remoteAddress: proxy.remoteAddress })).json();
      if (trust === '1') {
        expect(home.config.categories.map((c: { id: string }) => c.id)).toContain('business');
        expect(access).toMatchObject({ clientIp: '192.168.50.23', ignoredForwardedFor: null });
      } else {
        expect(home.config.categories.map((c: { id: string }) => c.id)).not.toContain('business');
        expect(access).toMatchObject({ clientIp: '172.18.0.2', ignoredForwardedFor: '192.168.50.23' });
      }
    }
  });

  it('alte Konfigurationen ohne Bereiche bleiben für alle sichtbar', async () => {
    const { a, headers, config } = await setup();
    for (const c of config.categories) {
      delete c.includeRanges;
      delete c.excludeRanges;
      for (const l of c.links) {
        delete l.includeRanges;
        delete l.excludeRanges;
      }
    }
    expect((await a.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config })).statusCode).toBe(200);
    expect((await linkIds(a, '203.0.113.9')).ids).toHaveLength(8);
  });
});

describe('Startseite als Suchmaschine', () => {
  it('liefert eine OpenSearch-Beschreibung mit PUBLIC_URL', async () => {
    const a = await makeApp({ PUBLIC_URL: 'https://start.example.ch' });
    const res = await a.inject({ url: '/opensearch.xml', headers: { host: 'app:8080' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/opensearchdescription+xml');
    expect(res.body).toContain('template="https://start.example.ch/?q={searchTerms}"');
    expect(res.body).toContain('template="https://start.example.ch/api/public/suggest?q={searchTerms}"');
    expect(res.body).not.toContain('app:8080');
  });

  it('schlägt Links für die Adressleiste vor, gefiltert nach IP', async () => {
    const a = await makeApp();
    const login = await a.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN });
    const headers = { cookie: `enterpage_admin=${encodeURIComponent(login.cookies.find((c) => c.name === 'enterpage_admin')!.value)}` };
    const { config } = (await a.inject({ url: '/api/admin/config', headers })).json();
    config.categories[2].links[1].includeRanges = ['10.0.0.0/8']; // HR-Portal
    expect((await a.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config })).statusCode).toBe(200);

    const res = await a.inject({ url: '/api/public/suggest?q=spesen', remoteAddress: '10.1.1.1' });
    expect(res.headers['content-type']).toContain('application/x-suggestions+json');
    expect(res.json()).toEqual(['spesen', ['HR-Portal'], ['Ferien, Spesen, Lohnabrechnung'], ['https://hr.example.ch']]);
    expect((await a.inject({ url: '/api/public/suggest?q=spesen', remoteAddress: '192.168.1.1' })).json()[1]).toEqual([]);
    expect((await a.inject('/api/public/suggest')).json()).toEqual(['', [], [], []]);
  });

  it('findet Links und erkennt genaue Titel', () => {
    const links = [
      { title: 'ERP', description: 'Aufträge', category: 'Business', keywords: ['sap'] },
      { title: 'ERP Test', description: '', category: 'Business' },
      { title: 'Ferien', description: '', category: 'HR' },
    ];
    expect(matchLinks(links, 'erp').map((l) => l.title)).toEqual(['ERP', 'ERP Test']);
    expect(matchLinks(links, 'sap').map((l) => l.title)).toEqual(['ERP']);
    expect(matchLinks(links, 'férien').map((l) => l.title)).toEqual(['Ferien']);
    expect(exactLink(links, ' erp ')?.title).toBe('ERP');
    expect(exactLink(links, 'er')).toBeNull();
  });
});

describe('activeStatus', () => {
  const base = { body: '', service: '', pinned: false, dismissible: true, createdBy: 'x', updatedAt: '', updatedBy: 'x' };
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
