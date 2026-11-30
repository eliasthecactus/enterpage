// Easter eggs. Purely client side: no network, no storage except "already shown today".

export type EggName =
  | 'confetti'
  | 'swissConfetti'
  | 'snow'
  | 'matrix'
  | 'barrelRoll'
  | 'konami'
  | 'sandwich'
  | 'self'
  | 'answer'
  | 'roman';

const EVENT = 'enterpage:egg';

export function fireEgg(name: EggName) {
  window.dispatchEvent(new CustomEvent<EggName>(EVENT, { detail: name }));
}

export function onEgg(fn: (name: EggName) => void) {
  const listener = (e: Event) => fn((e as CustomEvent<EggName>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

/**
 * Secret search phrases. Deliberately odd, so real searches are not swallowed.
 * Exact match after trimming and lower-casing.
 */
const SEARCH_EGGS: Record<string, EggName> = {
  'do a barrel roll': 'barrelRoll',
  'let it snow': 'snow',
  'follow the white rabbit': 'matrix',
  'sudo make me a sandwich': 'sandwich',
  enterpage: 'self',
  '42': 'answer',
  konfetti: 'confetti',
  confetti: 'confetti',
  coriandoli: 'confetti',
};

export function searchEgg(query: string): EggName | null {
  return SEARCH_EGGS[query.trim().toLowerCase().replace(/\s+/g, ' ')] ?? null;
}

export const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- canvas effects

interface Overlay {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
  remove: () => void;
}

function overlay(interactive = false): Overlay {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = `egg-canvas${interactive ? ' interactive' : ''}`;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  return { ctx, width, height, canvas, remove: () => canvas.remove() };
}

let running: (() => void) | null = null;

/** Runs one animation at a time. `frame` returns false when it is done. */
function animate(o: Overlay, durationMs: number, frame: (t: number, progress: number) => boolean | void): () => void {
  running?.();
  const start = performance.now();
  let raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    o.remove();
    if (running === stop) running = null;
  };
  const loop = (now: number) => {
    const t = now - start;
    if (t > durationMs || frame(t, t / durationMs) === false) return stop();
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  running = stop;
  return stop;
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);

export function confetti(colors: string[], durationMs = 4500) {
  const o = overlay();
  const pieces = Array.from({ length: 180 }, () => ({
    x: rand(0, o.width),
    y: rand(-o.height * 0.6, -10),
    vx: rand(-1.5, 1.5),
    vy: rand(2, 5),
    size: rand(6, 11),
    rot: rand(0, Math.PI * 2),
    vr: rand(-0.2, 0.2),
    color: colors[Math.floor(Math.random() * colors.length)],
  }));
  animate(o, durationMs, (_t, p) => {
    o.ctx.clearRect(0, 0, o.width, o.height);
    o.ctx.globalAlpha = p > 0.8 ? (1 - p) / 0.2 : 1;
    for (const c of pieces) {
      c.vy += 0.05;
      c.x += c.vx + Math.sin(c.y / 40);
      c.y += c.vy;
      c.rot += c.vr;
      o.ctx.save();
      o.ctx.translate(c.x, c.y);
      o.ctx.rotate(c.rot);
      o.ctx.fillStyle = c.color;
      o.ctx.fillRect(-c.size / 2, -c.size / 4, c.size, c.size / 2);
      o.ctx.restore();
    }
  });
}

export function snow(color: string, durationMs = 12_000) {
  const o = overlay();
  const flakes = Array.from({ length: 140 }, () => ({
    x: rand(0, o.width),
    y: rand(-o.height, 0),
    r: rand(1.5, 4),
    vy: rand(0.6, 1.8),
    phase: rand(0, Math.PI * 2),
  }));
  animate(o, durationMs, (t, p) => {
    o.ctx.clearRect(0, 0, o.width, o.height);
    o.ctx.globalAlpha = p > 0.85 ? (1 - p) / 0.15 : 0.9;
    o.ctx.fillStyle = color;
    for (const f of flakes) {
      f.y += f.vy;
      if (f.y > o.height + 5) f.y = -5;
      const x = f.x + Math.sin(t / 900 + f.phase) * 18;
      o.ctx.beginPath();
      o.ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
      o.ctx.fill();
    }
  });
}

/** Green rain. Click or Esc ends it early. */
export function matrix(durationMs = 9000) {
  const o = overlay(true);
  const size = 16;
  const columns = Math.ceil(o.width / size);
  const drops = Array.from({ length: columns }, () => rand(-40, 0));
  const glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉ0123456789ENTERPAGE';
  let last = 0;
  const stop = animate(o, durationMs, (t, p) => {
    if (t - last < 45) return;
    last = t;
    o.ctx.fillStyle = 'rgba(0, 0, 0, 0.09)';
    o.ctx.fillRect(0, 0, o.width, o.height);
    o.ctx.globalAlpha = p > 0.85 ? (1 - p) / 0.15 : 1;
    o.ctx.font = `${size}px monospace`;
    for (let i = 0; i < columns; i++) {
      o.ctx.fillStyle = Math.random() > 0.975 ? '#d7ffe0' : '#35e06b';
      o.ctx.fillText(glyphs[Math.floor(Math.random() * glyphs.length)], i * size, drops[i] * size);
      if (drops[i] * size > o.height && Math.random() > 0.97) drops[i] = 0;
      drops[i] += 1;
    }
  });
  const end = (e: Event) => {
    if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
    stop();
    window.removeEventListener('keydown', end);
  };
  o.canvas.addEventListener('click', end);
  window.addEventListener('keydown', end);
}

export function barrelRoll() {
  document.querySelector('.shell')?.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], {
    duration: 1400,
    easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
  });
}

// ---------------------------------------------------------------- calendar

export type SpecialDay = 'newYear' | 'nationalDay' | 'christmas' | 'newYearsEve' | 'weekend';

export function specialDay(now = new Date()): SpecialDay | null {
  const d = now.getDate();
  const m = now.getMonth() + 1;
  if (m === 1 && d === 1) return 'newYear';
  if (m === 8 && d === 1) return 'nationalDay';
  if (m === 12 && d >= 24 && d <= 26) return 'christmas';
  if (m === 12 && d === 31) return 'newYearsEve';
  if (now.getDay() === 5 && now.getHours() >= 15) return 'weekend';
  return null;
}

/** Roman numerals for the clock egg. Zero was "nulla". */
export function roman(n: number): string {
  if (n === 0) return 'N';
  const map: [number, string][] = [
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let out = '';
  for (const [v, s] of map) {
    while (n >= v) {
      out += s;
      n -= v;
    }
  }
  return out;
}

const AUTO_KEY = 'enterpage.egg';

/** Holiday effects play once per day and browser. */
export function claimDailyEffect(): boolean {
  const now = new Date();
  const today = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  try {
    if (localStorage.getItem(AUTO_KEY) === today) return false;
    localStorage.setItem(AUTO_KEY, today);
    return true;
  } catch {
    return false;
  }
}
