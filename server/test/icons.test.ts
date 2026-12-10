import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/env.js';
import { iconCandidates, imageSize, sniffImage } from '../src/icons.js';
import { FileStorage } from '../src/storage/file.js';
import { moveLink } from '../../web/src/util.js';
import type { Category } from '../../shared/schema.js';

const ADMIN = { username: 'admin', password: 'admin-password-123' };

/** A real PNG of the given size (white, opaque). */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, 'ascii'), data, Buffer.alloc(4)]); // CRC not checked here
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((width * 3 + 1) * height, 0xff);
  for (let y = 0; y < height; y++) raw[y * (width * 3 + 1)] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

let dir: string;
let app: FastifyInstance;
let site: Server;
let siteUrl: string;
let headers: { cookie: string };

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'enterpage-icons-'));
  const env = loadEnv({
    ADMIN_USERNAME: ADMIN.username,
    ADMIN_PASSWORD: ADMIN.password,
    SESSION_SECRET: 'y'.repeat(40),
    DATA_DIR: dir,
    CACHE_TTL_SECONDS: '0',
    WEB_DIR: path.join(dir, 'no-web'),
  });
  app = await buildApp(env, new FileStorage(dir), false);
  const res = await app.inject({ method: 'POST', url: '/api/admin/login', payload: ADMIN });
  const cookie = res.cookies.find((c) => c.name === 'enterpage_admin')!;
  headers = { cookie: `enterpage_admin=${encodeURIComponent(cookie.value)}` };

  // A small web site to import favicons from.
  site = createServer((req, res) => {
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(`<!doctype html><html><head>
        <link rel="icon" href="/small.png" sizes="16x16">
        <link rel='apple-touch-icon' href='/touch.png?a=1&amp;b=2'>
        <link rel="stylesheet" href="/x.css">
      </head><body>Hallo</body></html>`);
    } else if (req.url === '/touch.png?a=1&b=2') {
      res.setHeader('Content-Type', 'image/png');
      res.end(png(180, 180));
    } else if (req.url === '/small.png') {
      res.setHeader('Content-Type', 'image/png');
      res.end(png(16, 16));
    } else if (req.url === '/bare/') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<html><head><title>ohne Icon</title></head></html>');
    } else if (req.url === '/favicon.ico') {
      // ICO header with one 16x16 entry, enough for the sniffer.
      res.setHeader('Content-Type', 'image/x-icon');
      res.end(Buffer.from([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 22, 0, 0, 0]));
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
  siteUrl = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await app.close();
  await new Promise((resolve) => site.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

const uploadPng = (buf: Buffer) =>
  app.inject({ method: 'POST', url: '/api/admin/icons', headers: { ...headers, 'content-type': 'image/png' }, payload: buf });

describe('Icons', () => {
  it('erkennt Formate und Grössen', () => {
    expect(sniffImage(png(4, 4))).toBe('image/png');
    expect(imageSize(png(40, 30), 'image/png')).toEqual({ width: 40, height: 30 });
    expect(sniffImage(Buffer.from('GIF89a......'))).toBe('image/gif');
    expect(sniffImage(Buffer.from('<?xml version="1.0"?><svg/>'))).toBe('image/svg+xml');
    expect(sniffImage(Buffer.from('<html></html>'))).toBeNull();
  });

  it('speichert hochgeladene Icons und liefert sie mit Dauer-Cache aus', async () => {
    const res = await uploadPng(png(64, 64));
    expect(res.statusCode).toBe(201);
    const { id, icon } = res.json();
    expect(icon).toBe(`img:${id}`);
    // Same content, same id.
    expect((await uploadPng(png(64, 64))).json().id).toBe(id);
    const served = await app.inject(`/api/public/icons/${id}`);
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['cache-control']).toContain('immutable');
    expect((await app.inject('/api/public/icons/../config.json')).statusCode).toBe(404);
  });

  it('lehnt zu grosse und falsche Bilder ab', async () => {
    expect((await uploadPng(png(1024, 16))).statusCode).toBe(422);
    const svg = await app.inject({
      method: 'POST',
      url: '/api/admin/icons',
      headers: { ...headers, 'content-type': 'image/svg+xml' },
      payload: '<svg xmlns="http://www.w3.org/2000/svg"/>',
    });
    expect(svg.statusCode).toBe(415);
    const anon = await app.inject({ method: 'POST', url: '/api/admin/icons', headers: { 'content-type': 'image/png' }, payload: png(8, 8) });
    expect(anon.statusCode).toBe(401);
  });

  it('findet das beste Icon einer Seite', () => {
    const list = iconCandidates(
      '<link rel="icon" href="a.ico"><link rel="icon" type="image/svg+xml" href="/b.svg"><link href="c.png" rel="apple-touch-icon">',
      'https://x.example/app/',
    );
    expect(list.map((c) => c.url)).toEqual(['https://x.example/b.svg', 'https://x.example/app/c.png', 'https://x.example/app/a.ico']);
  });

  it('holt das Favicon einer Seite', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/admin/favicon', headers, payload: { url: `${siteUrl}/` } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(imageSize(res.rawPayload, 'image/png')).toEqual({ width: 180, height: 180 });

    const fallback = await app.inject({ method: 'POST', url: '/api/admin/favicon', headers, payload: { url: `${siteUrl}/bare/` } });
    expect(fallback.statusCode).toBe(200);
    expect(fallback.headers['content-type']).toBe('image/x-icon');

    const direct = await app.inject({ method: 'POST', url: '/api/admin/favicon', headers, payload: { url: `${siteUrl}/small.png` } });
    expect(imageSize(direct.rawPayload, 'image/png')).toEqual({ width: 16, height: 16 });

    const bad = await app.inject({ method: 'POST', url: '/api/admin/favicon', headers, payload: { url: 'file:///etc/passwd' } });
    expect(bad.statusCode).toBe(400);
  });

  it('räumt unbenutzte Icons auf und nimmt benutzte in den Export', async () => {
    const used = (await uploadPng(png(20, 20))).json();
    const unused = (await uploadPng(png(21, 21))).json();
    const fresh = (await uploadPng(png(22, 22))).json();
    // Older than the grace period.
    const old = new Date(Date.now() - 3 * 24 * 3600 * 1000);
    await utimes(path.join(dir, 'icons', unused.id), old, old);
    await utimes(path.join(dir, 'icons', used.id), old, old);

    const { config } = (await app.inject({ url: '/api/admin/config', headers })).json();
    config.categories[0].icon = used.icon;
    const saved = await app.inject({ method: 'PUT', url: '/api/admin/config', headers, payload: config });
    expect(saved.statusCode).toBe(200);
    await new Promise((r) => setTimeout(r, 50)); // clean-up runs after the answer

    expect((await app.inject(`/api/public/icons/${used.id}`)).statusCode).toBe(200);
    expect((await app.inject(`/api/public/icons/${unused.id}`)).statusCode).toBe(404);
    expect((await app.inject(`/api/public/icons/${fresh.id}`)).statusCode).toBe(200);

    const exported = (await app.inject({ url: '/api/admin/export', headers })).json();
    expect(Object.keys(exported.icons)).toEqual([used.id]);

    // Import into a fresh instance brings the icon file along.
    await rm(path.join(dir, 'icons', used.id));
    const imported = await app.inject({ method: 'POST', url: '/api/admin/import', headers, payload: exported });
    expect(imported.statusCode).toBe(200);
    expect((await app.inject(`/api/public/icons/${used.id}`)).statusCode).toBe(200);
  });
});

describe('moveLink', () => {
  const link = (id: string) => ({ id, title: id, url: 'https://x.example', description: '', icon: '', keywords: [], openInNewTab: false, includeRanges: [], excludeRanges: [] });
  const cats: Category[] = [
    { id: 'a', title: 'A', icon: '', includeRanges: [], excludeRanges: [], links: [link('1'), link('2'), link('3')] },
    { id: 'b', title: 'B', icon: '', includeRanges: [], excludeRanges: [], links: [link('4'), link('1')] },
  ];
  const ids = (cs: Category[]) => cs.map((c) => c.links.map((l) => l.id).join(','));

  it('verschiebt innerhalb einer Kategorie', () => {
    expect(ids(moveLink(cats, 'a', '1', 'a', 3))).toEqual(['2,3,1', '4,1']);
    expect(ids(moveLink(cats, 'a', '3', 'a', 0))).toEqual(['3,1,2', '4,1']);
    expect(moveLink(cats, 'a', '2', 'a', 2)).toBe(cats);
  });

  it('verschiebt in eine andere Kategorie und vermeidet doppelte Ids', () => {
    const moved = moveLink(cats, 'a', '2', 'b', 1);
    expect(ids(moved)).toEqual(['1,3', '4,2,1']);
    const clash = moveLink(cats, 'a', '1', 'b', 0);
    expect(clash[1].links[0].id).not.toBe('1');
    expect(clash[1].links[0].title).toBe('1');
    expect(clash[0].links.map((l) => l.id)).toEqual(['2', '3']);
  });
});
