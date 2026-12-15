/**
 * The celebration effects' layers on the screen (#1184): a template marks where a moment's effects
 * play with an empty `<time class="canccu-widget__fx canccu-widget__fx--confetti-sparkles"
 * datetime="<when it began>">` (a template holds no canvas); here each gets its canvas, drawn on
 * the screen's frame loop from the server clock (fx-draw.ts). The zone's motion level, written on
 * each tick, sets how lively they are; at `none` (and with reduced motion) the canvas holds one
 * still print and is not drawn again until its size changes.
 */
import { EFFECTS, drawEffects } from "./fx-draw.js";
import type { Ctx, Effect } from "./fx-draw.js";
import type { Level } from "./motion.js";

const LAYER = "time.canccu-widget__fx";
const KINDS = /\bcanccu-widget__fx--([a-z-]+)/;
const LEVELS: readonly Level[] = ["none", "calm", "lively", "party"];
const DARK = ["#ff4fd8", "#22e4ff", "#ffd166", "#4cf2a7", "#fbefff", "#b08cff", "#ff9f5a"];
const LIGHT = ["#0b63ce", "#b4235a", "#f2a900", "#1a7f4b", "#7c3aed", "#ef6c00", "#0ea5c6"];

/**
 * The effects a layer's class names, in the library's order. A `party` token adds the fireworks
 * at motion party only: the food's confetti and sparkles at lively, fireworks joining at party
 * (#1184, decision 6).
 */
export function effectsOf(el: Element, level: Level = "lively"): Effect[] {
  const names = (KINDS.exec(el.className)?.[1] ?? "").split("-");
  const party = level === "party" && names.includes("party");
  return EFFECTS.filter((e) => names.includes(e) || (party && e === "fireworks"));
}

/** Each tick: the zone's level on every layer, for the frame loop to read. */
export function syncEffects(root: ParentNode, level: Level): void {
  for (const el of root.querySelectorAll<HTMLElement>(LAYER)) el.dataset.canccuLevel = level;
}

/** The theme's ground is light (Daylight): darker pieces, no additive glow. */
function lightGround(el: Element): boolean {
  const bg = getComputedStyle(el).getPropertyValue("--canccu-color-background").trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(bg)?.[1];
  if (hex === undefined) return false;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0) > 0.5;
}

/** The theme's primary and accent first, then the library's own colours. */
function paletteOf(el: Element, light: boolean): string[] {
  const css = getComputedStyle(el);
  const own = ["--canccu-color-primary", "--canccu-color-accent"]
    .map((v) => css.getPropertyValue(v).trim())
    .filter((v) => v !== "");
  return [...own, ...(light ? LIGHT : DARK)];
}

/** One frame of every layer on screen at `nowMs` (the server's clock). */
export function fxFrame(root: ParentNode, nowMs: number): void {
  for (const el of root.querySelectorAll<HTMLElement>(LAYER)) {
    const level = LEVELS.find((l) => l === el.dataset.canccuLevel) ?? "none";
    const from = Date.parse(el.getAttribute("datetime") ?? "");
    const { width, height } = el.getBoundingClientRect();
    if (!Number.isFinite(from) || width < 1 || height < 1) continue;
    let canvas = el.querySelector("canvas");
    if (canvas === null) {
      canvas = document.createElement("canvas");
      el.append(canvas);
    }
    const [w, h] = [Math.round(width), Math.round(height)];
    const still = `${String(w)}x${String(h)}`;
    if (level === "none" && canvas.dataset.canccuStill === still) continue;
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    const ctx = canvas.getContext("2d") as unknown as Ctx | null;
    if (ctx === null) continue;
    const light = lightGround(el);
    const scene = { ctx, w, h, level, palette: paletteOf(el, light), light };
    drawEffects(scene, effectsOf(el, level), (nowMs - from) / 1000);
    if (level === "none") canvas.dataset.canccuStill = still;
    else delete canvas.dataset.canccuStill;
  }
}
