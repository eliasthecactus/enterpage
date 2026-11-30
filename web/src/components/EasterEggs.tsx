import { useEffect, useRef, useState } from 'react';
import { barrelRoll, claimDailyEffect, confetti, fireEgg, KONAMI, matrix, onEgg, prefersReducedMotion, snow, specialDay, type EggName } from '../eggs';
import { useT } from '../i18n';

const PARTY_COLORS = ['#f5b94a', '#5fd49a', '#ff6b6b', '#7cb2ff', '#c084fc'];
const SWISS_COLORS = ['#da291c', '#da291c', '#ffffff'];

/** Listens for the Konami code and egg events, plays effects and shows a short toast. */
export function EasterEggs({ hasOutage, isDark }: { hasOutage: boolean; isDark: boolean }) {
  const t = useT();
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number>(undefined);
  const ctx = useRef({ t, isDark });
  ctx.current = { t, isDark };

  useEffect(() => {
    const show = (text: string) => {
      setToast(text);
      window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => setToast(null), 5000);
    };
    return onEgg((name: EggName) => {
      const { t, isDark } = ctx.current;
      // Reduced motion: only the friendly texts, no animations.
      const motion = !prefersReducedMotion();
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2563eb';
      switch (name) {
        case 'confetti':
          if (motion) confetti([accent, ...PARTY_COLORS]);
          break;
        case 'swissConfetti':
          if (motion) confetti(SWISS_COLORS);
          break;
        case 'snow':
          if (motion) snow(isDark ? '#ffffff' : '#a9c1e3');
          break;
        case 'matrix':
          if (motion) {
            matrix();
            show(t.eggs.matrix);
          }
          break;
        case 'barrelRoll':
          if (motion) barrelRoll();
          break;
        case 'konami':
          if (motion) confetti([accent, ...PARTY_COLORS]);
          show(t.eggs.konami);
          break;
        case 'sandwich':
          show(t.eggs.sandwich);
          break;
        case 'self':
          show(t.eggs.self);
          break;
        case 'answer':
          show(t.eggs.answer);
          break;
        case 'roman':
          show(t.eggs.roman);
          break;
      }
    });
  }, []);

  // ↑ ↑ ↓ ↓ ← → ← → B A
  useEffect(() => {
    let pos = 0;
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      pos = key === KONAMI[pos] ? pos + 1 : key === KONAMI[0] ? 1 : 0;
      if (pos === KONAMI.length) {
        pos = 0;
        fireEgg('konami');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Holidays: one effect per day, never during an outage.
  useEffect(() => {
    if (hasOutage) return;
    const day = specialDay();
    const effect: EggName | null =
      day === 'nationalDay' ? 'swissConfetti' : day === 'christmas' ? 'snow' : day === 'newYear' || day === 'newYearsEve' ? 'confetti' : null;
    if (!effect || !claimDailyEffect()) return;
    const id = window.setTimeout(() => fireEgg(effect), 800);
    return () => window.clearTimeout(id);
  }, [hasOutage]);

  // For whoever opens the developer tools.
  useEffect(() => {
    console.log(
      '%c enterpage %c ' + ctx.current.t.eggs.console,
      'background:#2563eb;color:#fff;border-radius:4px;padding:2px 6px;font-weight:700',
      'color:inherit',
    );
  }, []);

  return toast ? (
    <div className="egg-toast" role="status">
      {toast}
    </div>
  ) : null;
}
