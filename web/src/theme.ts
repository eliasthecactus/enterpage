import { useEffect, useState } from 'react';
import type { UserLayout } from '../../shared/schema';

/** Sets data-theme on <html>; "system" removes it so the CSS media query decides. */
export function applyTheme(theme: UserLayout['theme']) {
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
  try {
    localStorage.setItem('enterpage.theme', theme);
  } catch {
    /* storage blocked: theme still works for this page view */
  }
}

/** Applies the last theme before data arrives, to avoid a light flash in dark mode. */
export function applyCachedTheme() {
  try {
    const t = localStorage.getItem('enterpage.theme');
    if (t === 'light' || t === 'dark') applyTheme(t);
  } catch {
    /* ignore */
  }
}

function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function applyAccent(hex: string) {
  const root = document.documentElement.style;
  root.setProperty('--accent', hex);
  root.setProperty('--accent-contrast', luminance(hex) > 0.4 ? '#0b1220' : '#ffffff');
  const [r, g, b] = hexToRgb(hex);
  root.setProperty('--accent-rgb', `${r} ${g} ${b}`);
}

export function usePrefersDark() {
  const query = '(prefers-color-scheme: dark)';
  const [dark, setDark] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const fn = () => setDark(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  return dark;
}

export function useIsDark(theme: UserLayout['theme']) {
  const prefersDark = usePrefersDark();
  return theme === 'dark' || (theme === 'system' && prefersDark);
}
