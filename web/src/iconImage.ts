import { api, ApiError, noteStatus } from './api';

/** Own icons are stored as "img:<id>" and served from here. */
export const IMG_PREFIX = 'img:';
const ICON_PX = 128;

export function iconImageId(icon: string | undefined): string | null {
  if (!icon?.startsWith(IMG_PREFIX)) return null;
  const id = icon.slice(IMG_PREFIX.length);
  return /^[a-f0-9]{24}$/.test(id) ? id : null;
}

export const iconImageUrl = (id: string) => `/api/public/icons/${id}`;

/** Through a data: URL, because the page's CSP allows data: images but not blob:. */
function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('decode'));
      img.src = reader.result as string;
    };
    reader.readAsDataURL(blob);
  });
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * Scales any image the browser can show (PNG, JPG, GIF, WebP, SVG, ICO, AVIF …) to at most
 * 128 × 128 pixels and encodes it as WebP, or PNG when that is smaller or WebP isn't available.
 * Small raster images stay at their size; SVGs are rendered at full size.
 */
export async function toIconBlob(file: Blob): Promise<Blob> {
  const img = await loadImage(file);
  const svg = file.type === 'image/svg+xml';
  let w = img.naturalWidth || ICON_PX;
  let h = img.naturalHeight || ICON_PX;
  const scale = svg ? ICON_PX / Math.max(w, h) : Math.min(1, ICON_PX / Math.max(w, h));
  w = Math.max(1, Math.round(w * scale));
  h = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  const [webp, png] = await Promise.all([toBlob(canvas, 'image/webp', 0.9), toBlob(canvas, 'image/png')]);
  const candidates = [webp?.type === 'image/webp' ? webp : null, png].filter((b): b is Blob => !!b);
  if (!candidates.length) throw new Error('encode');
  return candidates.reduce((a, b) => (b.size < a.size ? b : a));
}

/** Scales the image and stores it on the server. Returns the icon value ("img:<id>"). */
export async function uploadIcon(file: Blob): Promise<string> {
  const blob = await toIconBlob(file);
  const res = await api.post<{ icon: string }>('/api/admin/icons', blob);
  return res.icon;
}

/** Lets the server fetch the icon of a web page (no CORS limits there), then scales and stores it. */
export async function importFavicon(pageUrl: string): Promise<string> {
  const res = await fetch('/api/admin/favicon', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'image/*,application/json' },
    body: JSON.stringify({ url: pageUrl }),
    credentials: 'same-origin',
  });
  noteStatus('/api/admin/favicon', res.status);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data.error ?? `Fehler ${res.status}`);
  }
  const type = res.headers.get('content-type')?.split(';')[0] ?? '';
  const blob = new Blob([await res.arrayBuffer()], { type });
  return uploadIcon(blob);
}
