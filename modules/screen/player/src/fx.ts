/**
 * The celebration effects' layers on the screen (#1184): a template marks where a moment's effects
 * play with an empty `<time class="lanstage-widget__fx lanstage-widget__fx--confetti-sparkles"
 * datetime="<when it began>">` (a template holds no canvas); here each gets its canvas, drawn on
 * the screen's frame loop from the server clock (fx-draw.ts). The zone's motion level, written on
 * each tick, sets how lively they are; at `none` (and with reduced motion) the canvas holds one
 * still print and is not drawn again until its size, the theme or its effects change.
 */
import { EFFECTS, drawEffects } from "./fx-draw.js";
import type { Ctx, Effect } from "./fx-draw.js";
import type { Level } from "./motion.js";

const LAYER = "time.lanstage-widget__fx";
const KINDS = /\blanstage-widget__fx--([a-z-]+)/;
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

/** What a frame draws a layer with, as the last tick read it. */
interface Look {
  w: number;
  h: number;
  light: boolean;
  palette: string[];
}
const looks = new WeakMap<Element, Look>();

/**
 * Each tick: the zone's level on every layer, and its size and the theme's ground and colours, for
 * the frame loop to read. Read here, once a second, not on every frame: each read forces style
 * and layout, for a whole champion hold on a signage PC (#1256).
 */
export function syncEffects(root: ParentNode, level: Level): void {
  for (const el of root.querySelectorAll<HTMLElement>(LAYER)) {
    el.dataset.lanstageLevel = level;
    const { width, height } = el.getBoundingClientRect();
    const light = lightGround(el);
    looks.set(el, { w: Math.round(width), h: Math.round(height), light, palette: paletteOf(el, light) }); // prettier-ignore
  }
}

/** The theme's ground is light (Daylight): darker pieces, no additive glow. */
function lightGround(el: Element): boolean {
  const bg = getComputedStyle(el).getPropertyValue("--lanstage-color-background").trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(bg)?.[1];
  if (hex === undefined) return false;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0) > 0.5;
}

/**
 * The theme's primary and accent first, then the library's own colours; a view in its own look
 * names all of its colours in `--lanstage-fx-colors` (the Finals champions' gold, red and white,
 * #1724).
 */
function paletteOf(el: Element, light: boolean): string[] {
  const css = getComputedStyle(el);
  const named = css.getPropertyValue("--lanstage-fx-colors").split(",").map((v) => v.trim()).filter((v) => v !== ""); // prettier-ignore
  if (named.length > 0) return named;
  const own = ["--lanstage-color-primary", "--lanstage-color-accent"]
    .map((v) => css.getPropertyValue(v).trim())
    .filter((v) => v !== "");
  return [...own, ...(light ? LIGHT : DARK)];
}

/** One frame of every layer on screen at `nowMs` (the server's clock). */
export function fxFrame(root: ParentNode, nowMs: number): void {
  for (const el of root.querySelectorAll<HTMLElement>(LAYER)) {
    const level = LEVELS.find((l) => l === el.dataset.lanstageLevel) ?? "none";
    const from = Date.parse(el.getAttribute("datetime") ?? "");
    const look = looks.get(el);
    if (!Number.isFinite(from) || look === undefined || look.w < 1 || look.h < 1) continue;
    const { w, h, light, palette } = look;
    let canvas = el.querySelector("canvas");
    if (canvas === null) {
      canvas = document.createElement("canvas");
      el.append(canvas);
    }
    const effects = effectsOf(el, level);
    // The theme, the effects and their start too: a switch to Daylight at none, or a layer kept
    // for another moment, prints the still again (#1331).
    const still = `${String(w)}x${String(h)}:${String(light)}:${palette.join(",")}:${effects.join("-")}:${String(from)}`; // prettier-ignore
    if (level === "none" && canvas.dataset.lanstageStill === still) continue;
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    const ctx = canvas.getContext("2d") as unknown as Ctx | null;
    if (ctx === null) continue;
    const scene = { ctx, w, h, level, palette, light };
    drawEffects(scene, effects, (nowMs - from) / 1000);
    if (level === "none") canvas.dataset.lanstageStill = still;
    else delete canvas.dataset.lanstageStill;
  }
}
