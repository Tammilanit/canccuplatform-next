/**
 * The celebration effects (#1184, frame r5-07): confetti, fireworks, streamers and sparkles drawn
 * on a canvas, every piece a pure function of the time since the moment began and its index (no
 * state), so every screen of a zone draws the same frame and a reload picks up where it was. The
 * motion level sets how many pieces and how fast; at `none` (and with reduced motion, which reads
 * as `none`) the layer is a still print: the frame at `STILL_S`, fireworks off. Ported from the
 * approved mockups' effects (s1-redesign round 5, fx.mjs).
 */
import type { Level } from "./motion.js";

export type Effect = "confetti" | "fireworks" | "streamers" | "sparkles";
export const EFFECTS: readonly Effect[] = ["confetti", "fireworks", "streamers", "sparkles"];

/** The still print's moment: a mid-animation frame, as the approved PNGs show. */
export const STILL_S = 3.4;

interface LevelTune {
  /** Speed of time; 0 holds the still print. */
  speed: number;
  confetti: number;
  /** Seconds between rockets; 0: none. */
  fireworks: number;
  streamers: number;
  sparkles: number;
}

export const TUNE: Record<Level, LevelTune> = {
  none: { speed: 0, confetti: 36, fireworks: 0, streamers: 10, sparkles: 16 },
  calm: { speed: 0.55, confetti: 55, fireworks: 4.6, streamers: 10, sparkles: 16 },
  lively: { speed: 1, confetti: 130, fireworks: 2.3, streamers: 18, sparkles: 30 },
  party: { speed: 1.2, confetti: 210, fireworks: 1.15, streamers: 30, sparkles: 48 },
};

/** The animation's time for `elapsed` seconds since the moment began: fixed at `none`. */
export const fxTime = (level: Level, elapsed: number): number =>
  STILL_S + Math.max(0, elapsed) * TUNE[level].speed;

/** A stable pseudo-random number in [0, 1) for piece `i` and seed `s`. */
export function hash(i: number, s: number): number {
  const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** The drawing surface: the 2D context's calls the effects use, so a test can record them. */
export type Ctx = Pick<
  CanvasRenderingContext2D,
  | "save" | "restore" | "translate" | "rotate" | "scale" | "beginPath" | "arc" | "fill" | "fillRect"
  | "moveTo" | "lineTo" | "stroke" | "quadraticCurveTo" | "clearRect"
> & {
  fillStyle: unknown; strokeStyle: unknown; globalAlpha: number; lineWidth: number;
  lineCap: CanvasLineCap; lineJoin: CanvasLineJoin; globalCompositeOperation: GlobalCompositeOperation;
}; // prettier-ignore

export interface Scene {
  ctx: Ctx;
  w: number;
  h: number;
  level: Level;
  palette: readonly string[];
  light: boolean;
}

const H = hash;
const SEED = 1;
const area = (s: Scene) => Math.max(0.16, (s.w * s.h) / (1920 * 1080));

function confetti(s: Scene, t: number): void {
  const { ctx, w, h, palette } = s;
  const n = Math.round(TUNE[s.level].confetti * area(s));
  for (let i = 0; i < n; i++) {
    const v = 110 + H(i, SEED + 1) * 130;
    const x0 = H(i, SEED + 2) * w;
    const off = H(i, SEED + 3) * (h + 60);
    const amp = 14 + H(i, SEED + 4) * 36;
    const wave = 0.7 + H(i, SEED + 5) * 1.3;
    const ph = H(i, SEED + 6) * 6.28;
    const spin = 2 + H(i, SEED + 7) * 5;
    const y = ((t * v + off) % (h + 60)) - 30;
    const x = x0 + amp * Math.sin(wave * t + ph);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ph + t * spin * 0.3);
    ctx.fillStyle = palette[i % palette.length];
    ctx.globalAlpha = 0.92;
    if (i % 9 === 0) {
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, 6.28);
      ctx.fill();
    } else {
      ctx.scale(1, Math.cos(t * spin + ph));
      ctx.fillRect(-9, -4.5, 14 + H(i, SEED + 8) * 8, 9);
    }
    ctx.restore();
  }
  if (s.level === "party") cannons(s, t);
}

/** At `party`, two confetti cannons from the bottom corners every 5 s. */
function cannons(s: Scene, t: number): void {
  const { ctx, w, h, palette } = s;
  const burst = Math.floor(t / 5);
  const tau = t - burst * 5;
  if (tau > 3.4) return;
  const n = Math.round(70 * Math.sqrt(area(s)));
  for (let side = 0; side < 2; side++)
    for (let i = 0; i < n; i++) {
      const k = burst * 997 + side * 131 + i;
      const ang = -1.05 - H(k, 21) * 0.5;
      const sp = (900 + H(k, 22) * 700) * Math.sqrt(area(s));
      const f = (1 - Math.exp(-1.8 * tau)) / 1.8;
      const x = (side ? w : 0) + Math.cos(ang) * sp * (side ? -1 : 1) * f;
      const y = h + Math.sin(ang) * sp * f + 120 * tau * tau;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tau * 6 + k);
      ctx.scale(1, Math.cos(tau * 9 + k));
      ctx.globalAlpha = Math.min(1, (3.4 - tau) * 1.2);
      ctx.fillStyle = palette[k % palette.length];
      ctx.fillRect(-8, -4, 16, 8);
      ctx.restore();
    }
}

function fireworks(s: Scene, t: number): void {
  const { ctx, w, h, palette } = s;
  const period = TUNE[s.level].fireworks;
  if (period === 0) return;
  const now = Math.floor(t / period);
  const life = 2.4;
  const party = s.level === "party";
  ctx.save();
  if (!s.light) ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  for (let k = now - 3; k <= now; k++) {
    const tau = t - k * period - H(k, SEED + 30) * period * 0.4;
    if (tau < 0 || tau > life + 0.55) continue;
    const cx = w * (0.1 + H(k, SEED + 11) * 0.8);
    const cy = h * (0.1 + H(k, SEED + 12) * 0.38);
    const col = palette[Math.floor(H(k, SEED + 13) * palette.length)] ?? "#fff";
    const col2 = palette[Math.floor(H(k, SEED + 14) * palette.length)] ?? "#fff";
    const r = (210 + H(k, SEED + 15) * 110) * (party ? 1.15 : 1);
    if (tau < 0.55) {
      // The rocket rises.
      const q = tau / 0.55;
      const y = h + (cy - h) * (1 - (1 - q) * (1 - q));
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(cx, y, 4, 0, 6.28);
      ctx.fill();
      continue;
    }
    const tb = tau - 0.55;
    const n = party ? 64 : 48;
    const alpha = Math.pow(Math.max(0, 1 - tb / life), 1.5);
    const at = (j: number, tt: number): [number, number] => {
      const an = (j / n) * 6.283 + H(k * 7 + j, 16) * 0.15;
      const sp = r * (0.75 + H(k * 13 + j, 17) * 0.25);
      const f = 1 - Math.exp(-2.6 * tt);
      return [cx + Math.cos(an) * sp * f, cy + Math.sin(an) * sp * f + 38 * tt * tt];
    };
    for (let j = 0; j < n; j++) {
      const [x, y] = at(j, tb);
      const [x2, y2] = at(j, Math.max(0, tb - 0.14));
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = j % 3 ? col : col2;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function streamers(s: Scene, t: number): void {
  const { ctx, w, h, palette } = s;
  const n = Math.round(TUNE[s.level].streamers * Math.max(0.35, Math.sqrt(area(s))));
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 0; i < n; i++) {
    const len = 120 + H(i, SEED + 40) * 90;
    const v = 70 + H(i, SEED + 41) * 60;
    const x0 = H(i, SEED + 42) * w;
    const off = H(i, SEED + 43) * (h + len);
    const amp = 10 + H(i, SEED + 44) * 12;
    const wave = 1.4 + H(i, SEED + 45) * 1.2;
    const ph = H(i, SEED + 46) * 6.28;
    const yh = ((t * v + off) % (h + len + 40)) - 20;
    const xh = x0 + 30 * Math.sin(t * 0.6 + ph);
    ctx.strokeStyle = palette[(i + 2) % palette.length];
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 7;
    ctx.beginPath();
    for (let u = 0; u <= len; u += 5) {
      const x = xh + amp * Math.sin(u * 0.055 + wave * t + ph);
      if (u === 0) ctx.moveTo(x, yh - u);
      else ctx.lineTo(x, yh - u);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function star(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
}

function sparkles(s: Scene, t: number): void {
  const { ctx, w, h } = s;
  const n = Math.round(TUNE[s.level].sparkles * Math.max(0.4, Math.sqrt(area(s))));
  ctx.save();
  for (let i = 0; i < n; i++) {
    const x = H(i, SEED + 50) * w;
    const y = H(i, SEED + 51) * h;
    const period = 1.3 + H(i, SEED + 52) * 1.6;
    const tau = (t + H(i, SEED + 53) * period) % period;
    const a = Math.pow(Math.sin((Math.PI * tau) / period), 2);
    ctx.globalAlpha = a;
    ctx.fillStyle = s.light ? (i % 3 ? "#f2a900" : "#b4235a") : i % 3 ? "#fff6d8" : "#ffd166";
    star(ctx, x, y, (10 + H(i, SEED + 54) * 18) * (0.5 + 0.5 * a));
  }
  ctx.restore();
}

const DRAW: Record<Effect, (s: Scene, t: number) => void> = {
  confetti,
  fireworks,
  streamers,
  sparkles,
};

/** One frame of `effects`, `elapsed` seconds after the moment began. Fireworks never stand still. */
export function drawEffects(s: Scene, effects: readonly Effect[], elapsed: number): void {
  s.ctx.clearRect(0, 0, s.w, s.h);
  const t = fxTime(s.level, elapsed);
  for (const e of effects) if (!(s.level === "none" && e === "fireworks")) DRAW[e](s, t);
}
