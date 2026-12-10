import { createHash } from 'node:crypto';
import type { SiteConfig } from '../../shared/schema.js';
import type { Storage } from './storage/types.js';

/**
 * Own icons for links and categories. The admin's browser scales every image to at most
 * ICON_MAX_PX and sends PNG or WebP, the server only checks and stores it.
 * Stored content-addressed, so a URL never changes its content and can be cached forever.
 */
export const ICON_PREFIX = 'img:';
export const ICON_MAX_BYTES = 256 * 1024;
export const ICON_MAX_PX = 512;
const ICON_ID = /^[a-f0-9]{24}$/;
/** Unused icons are kept this long, so an upload isn't lost before the config is saved. */
const GC_GRACE_MS = 24 * 3600 * 1000;

export const iconKey = (id: string) => `icons/${id}`;
export const isIconId = (id: string) => ICON_ID.test(id);

/** Checks the file content, not just the declared Content-Type. */
export function sniffImage(buf: Buffer): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (buf.length >= 6 && (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a')) return 'image/gif';
  if (buf.length >= 6 && buf.readUInt32BE(0) === 0x00000100 && buf.readUInt16LE(4) > 0) return 'image/x-icon';
  const head = buf.subarray(0, 1024).toString('utf8').replace(/^﻿/, '').trimStart().toLowerCase();
  if (head.startsWith('<svg') || ((head.startsWith('<?xml') || head.startsWith('<!--') || head.startsWith('<!doctype svg')) && head.includes('<svg'))) {
    return 'image/svg+xml';
  }
  return null;
}

/** Pixel size of a PNG or WebP, null when the header can't be read. */
export function imageSize(buf: Buffer, type: string): { width: number; height: number } | null {
  if (type === 'image/png' && buf.length >= 24) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (type === 'image/webp' && buf.length >= 30) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    if (chunk === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) };
    }
    if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  }
  return null;
}

export class IconError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

/** Validates an icon (small PNG or WebP) and stores it. Returns its id. */
export async function saveIcon(storage: Storage, data: Buffer): Promise<string> {
  if (data.length === 0 || data.length > ICON_MAX_BYTES) throw new IconError(413, 'Icon zu gross (max. 256 KB)');
  const type = sniffImage(data);
  if (type !== 'image/png' && type !== 'image/webp') throw new IconError(415, 'Icons müssen als PNG oder WebP ankommen');
  const size = imageSize(data, type);
  if (!size || size.width < 1 || size.height < 1 || size.width > ICON_MAX_PX || size.height > ICON_MAX_PX) {
    throw new IconError(422, `Icon darf höchstens ${ICON_MAX_PX} × ${ICON_MAX_PX} Pixel haben`);
  }
  const id = createHash('sha256').update(data).digest('hex').slice(0, 24);
  if (!(await storage.getBlob(iconKey(id)))) await storage.putBlob(iconKey(id), data, type);
  return id;
}

/** Ids of all own icons the config uses. */
export function usedIcons(config: SiteConfig): Set<string> {
  const ids = new Set<string>();
  const add = (icon: string) => {
    if (icon.startsWith(ICON_PREFIX)) ids.add(icon.slice(ICON_PREFIX.length));
  };
  for (const cat of config.categories) {
    add(cat.icon);
    for (const link of cat.links) add(link.icon);
  }
  return ids;
}

/** Deletes icons no config references any more, after a grace period. */
export async function collectIcons(storage: Storage, config: SiteConfig, now = Date.now()): Promise<number> {
  const used = usedIcons(config);
  let removed = 0;
  for (const entry of await storage.list('icons/')) {
    const id = entry.key.slice('icons/'.length);
    if (used.has(id) || now - entry.modified < GC_GRACE_MS) continue;
    await storage.delete(entry.key);
    removed++;
  }
  return removed;
}

// ---------------------------------------------------------------- favicon import

const FETCH_TIMEOUT_MS = 6000;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_FETCHED_ICON_BYTES = 2 * 1024 * 1024;
const MAX_CANDIDATES = 6;
const UA = 'Mozilla/5.0 (compatible; enterpage icon import)';

/** Reads at most max + 1 bytes, so callers can tell "exactly max" from "too big". */
async function readLimited(res: Response, max: number): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(chunk));
    total += chunk.length;
    if (total > max) break; // enough for the <head> of a page; for an image it's an error
  }
  return Buffer.concat(chunks).subarray(0, max + 1);
}

function get(url: string, accept: string) {
  return fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { 'User-Agent': UA, Accept: accept },
  });
}

const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function decodeEntities(s: string) {
  return s
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

interface Candidate {
  url: string;
  score: number;
}

/** Icon links from the page's HTML, best first: SVG, then the biggest stated size. */
export function iconCandidates(html: string, pageUrl: string): Candidate[] {
  const head = html.slice(0, MAX_HTML_BYTES);
  let base = pageUrl;
  const baseTag = /<base\b[^>]*href\s*=\s*["']([^"']+)["']/i.exec(head);
  if (baseTag) {
    try {
      base = new URL(decodeEntities(baseTag[1]), pageUrl).href;
    } catch {
      /* keep page url */
    }
  }
  const found: Candidate[] = [];
  for (const [tag] of head.matchAll(/<link\b[^>]*>/gi)) {
    const attrs: Record<string, string> = {};
    for (const m of tag.slice(5).matchAll(attrRe)) attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
    const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/);
    const isTouch = rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed');
    if (!rel.includes('icon') && !isTouch && !rel.includes('mask-icon')) continue;
    if (!attrs.href) continue;
    let url: string;
    try {
      url = new URL(attrs.href.trim(), base).href;
    } catch {
      continue;
    }
    if (!/^(https?:|data:image\/)/i.test(url)) continue;
    const sizes = (attrs.sizes ?? '').toLowerCase();
    const isSvg = (attrs.type ?? '').toLowerCase().includes('svg') || /\.svg(\?|#|$)/i.test(url) || url.startsWith('data:image/svg');
    let score: number;
    if (rel.includes('mask-icon')) score = 5; // single-colour silhouette, only as a last resort
    else if (isSvg || sizes === 'any') score = 1000;
    else {
      const px = Math.max(0, ...[...sizes.matchAll(/(\d+)x(\d+)/g)].map((m) => Number(m[1])));
      score = px || (isTouch ? 180 : 32);
    }
    found.push({ url, score });
  }
  return found.sort((a, b) => b.score - a.score);
}

function decodeDataUrl(url: string): Buffer | null {
  const m = /^data:image\/[a-z0-9.+-]+(;[^,]*)?,(.*)$/is.exec(url);
  if (!m) return null;
  return m[1]?.includes('base64') ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]), 'utf8');
}

async function fetchImage(url: string): Promise<{ data: Buffer; type: string } | null> {
  if (url.startsWith('data:')) {
    const data = decodeDataUrl(url);
    const type = data && data.length <= MAX_FETCHED_ICON_BYTES ? sniffImage(data) : null;
    return data && type ? { data, type } : null;
  }
  try {
    const res = await get(url, 'image/avif,image/webp,image/svg+xml,image/*,*/*;q=0.8');
    if (!res.ok) return null;
    const data = await readLimited(res, MAX_FETCHED_ICON_BYTES);
    if (data.length > MAX_FETCHED_ICON_BYTES) return null;
    const type = sniffImage(data);
    return type ? { data, type } : null;
  } catch {
    return null;
  }
}

/**
 * Finds the best icon for a web page: the page's own icon links, then /favicon.ico.
 * The URL may also point to an image directly. Only http(s), with timeouts and size limits.
 * Admin only: the server fetches what the admin asks for, which may be an internal address.
 */
export async function findFavicon(pageUrl: string): Promise<{ data: Buffer; type: string; source: string }> {
  let start: URL;
  try {
    start = new URL(pageUrl);
  } catch {
    throw new IconError(400, 'Ungültige URL');
  }
  if (start.protocol !== 'http:' && start.protocol !== 'https:') throw new IconError(400, 'Nur http- oder https-URLs erlaubt');

  const candidates: Candidate[] = [];
  let finalUrl = start.href;
  let reached = false;
  try {
    const res = await get(start.href, 'text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.8');
    reached = true;
    finalUrl = res.url || start.href;
    const body = await readLimited(res, MAX_HTML_BYTES);
    // The URL itself is an image.
    const direct = sniffImage(body);
    const html = /html/i.test(res.headers.get('content-type') ?? '');
    if (res.ok && direct && !(direct === 'image/svg+xml' && html) && body.length <= MAX_HTML_BYTES) {
      return { data: body, type: direct, source: finalUrl };
    }
    candidates.push(...iconCandidates(body.toString('utf8'), finalUrl));
  } catch {
    /* page not reachable: still try /favicon.ico below */
  }
  const origins = [...new Set([new URL(finalUrl).origin, start.origin])];
  for (const origin of origins) candidates.push({ url: `${origin}/favicon.ico`, score: 1 });

  const tried = new Set<string>();
  for (const c of candidates) {
    if (tried.has(c.url) || tried.size >= MAX_CANDIDATES) continue;
    tried.add(c.url);
    const img = await fetchImage(c.url);
    if (img) return { ...img, source: c.url.startsWith('data:') ? finalUrl : c.url };
  }
  throw new IconError(reached ? 404 : 502, reached ? 'Auf der Seite wurde kein Icon gefunden' : 'Seite nicht erreichbar');
}
