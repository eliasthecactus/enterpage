import { repairPrefs, userBackupSchema, userPrefsSchema, type UserBackup, type UserPrefs } from '../../shared/schema';

/** Personal settings live only in this browser. The server never sees them. */
const KEY = 'enterpage.prefs';

export const defaultPrefs = (): UserPrefs => userPrefsSchema.parse({});

/** null = nothing saved yet (first visit, onboarding) or storage blocked. */
export function loadPrefs(): UserPrefs | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return repairPrefs(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** false when the browser blocks storage (e.g. strict privacy mode). */
export function savePrefs(prefs: UserPrefs): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

/** Calls back when another tab changed the settings. Returns the unsubscribe function. */
export function onPrefsChanged(fn: () => void): () => void {
  // key null: the whole storage was cleared.
  const listener = (e: StorageEvent) => (e.key === KEY || e.key === null) && fn();
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

export function clearPrefs() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

export function downloadBackup(prefs: UserPrefs) {
  const backup: UserBackup = { app: 'enterpage', kind: 'user-settings', version: 1, exportedAt: new Date().toISOString(), prefs };
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `enterpage-einstellungen-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads a backup file. Throws when it is not a valid enterpage backup. */
export async function readBackup(file: File): Promise<UserPrefs> {
  if (file.size > 1024 * 1024) throw new Error('too large');
  const parsed = userBackupSchema.safeParse(JSON.parse(await file.text()));
  if (!parsed.success) throw new Error('invalid');
  return parsed.data.prefs;
}
