import { siteConfigSchema, type PublicConfig } from '../../shared/schema';

/** Last config the server delivered, so the page still works when the server is unreachable. */
const KEY = 'enterpage.offline';

export function saveOfflineConfig(config: PublicConfig) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ savedAt: new Date().toISOString(), config }));
  } catch {
    /* storage blocked: no offline copy */
  }
}

export function loadOfflineConfig(): { config: PublicConfig; savedAt: Date } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!raw) return null;
    const parsed = siteConfigSchema.safeParse(raw.config);
    const savedAt = new Date(raw.savedAt);
    if (!parsed.success || Number.isNaN(savedAt.getTime())) return null;
    return { config: parsed.data, savedAt };
  } catch {
    return null;
  }
}

/** The service worker keeps the app shell (HTML, JS, CSS, logos) for offline use. Only in production builds. */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
