/**
 * Names that step down to fit instead of ending in "…" (#1585).
 *
 * A milestone's full screen names a game in two places (celebrate.css): the top game's tile, its
 * name alone (#1242), and one game's milestone, "of us in …" (#1497). At the frame's sizes a long
 * name wrapped to three lines and pushed the tiles under the ticker the full screen keeps. Each of
 * the two steps down on its own until it takes two lines at most, no word of it is cut, and the
 * tiles end over the box's foot. A short name keeps the frame's size: a line too many is the only
 * reason to step, so one line never shrinks for room the number's glow takes.
 *
 * The reveal's winner slam (08s1, tourney-reveal-winner.css): its name is the frame's biggest type, one
 * line, and a portrait screen's width cut it to "KESTR…". It steps down until it fits whole.
 */
import { measureEpoch, textCut } from "./fit.js";

const FULL = '.lanstage-region[data-role="full"] > .lanstage-widget--milestone';
/** The tiles' names before the label: the label steps for the foot only once the tiles have (#1644). */
const NAMES = [":scope > .lanstage-widget__tiles strong", ":scope > .lanstage-widget__label"];
/** The sizes a name takes, over the frame's; the last is 3.2 units for a tile, over the type floor. */
const STEPS = [1, 0.85, 0.72, 0.6, 0.5];
const SLAM_NAME = ".lanstage-widget__tr-slam .lanstage-widget__tr-name";
/** The slam's name's sizes: its last 8 units, still the frame's largest words but its place. */
const SLAM_STEPS = [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35];

/** The text's lines, by their tops, and whether a word of it runs past the part's sides. */
function linesOf(part: HTMLElement): { lines: number; cut: boolean } {
  const range = part.ownerDocument.createRange();
  range.selectNodeContents(part);
  const rects = [...range.getClientRects()];
  const box = part.getBoundingClientRect();
  return {
    lines: new Set(rects.map((r) => Math.round(r.top))).size,
    cut: rects.some((r) => r.left < box.left - 0.5 || r.right > box.right + 0.5),
  };
}

/**
 * Whether a tile runs past the box's content foot or into a ticker the full screen keeps: the box
 * runs to the screen's edge, its content centred there, so the ticker's rows lie over its foot.
 */
function pastFoot(box: HTMLElement): boolean {
  const rect = box.getBoundingClientRect();
  const scale = box.offsetHeight === 0 ? 1 : rect.height / box.offsetHeight;
  const tickers = [...box.ownerDocument.querySelectorAll('.lanstage-region[data-role="ticker"]')]
    .map((t) => t.getBoundingClientRect())
    .filter((t) => t.height > 0 && t.top > rect.top && t.left < rect.right && t.right > rect.left);
  const foot = Math.min(
    rect.bottom - parseFloat(getComputedStyle(box).paddingBottom) * scale,
    ...tickers.map((t) => t.top),
  );
  const tiles = box.querySelectorAll(":scope > .lanstage-widget__tiles > li");
  return [...tiles].some((li) => li.getBoundingClientRect().bottom > foot + 0.5);
}

/**
 * Whether the box is still moved or scaled against the ticker, which is not: an entering slot
 * (lanstage-slot--in), then its transform's transition back over 1.2 s or more (screen.css), or a
 * step's rise or slide (claims.css). The computed transform is the one drawn at this frame.
 */
function moving(box: HTMLElement): boolean {
  if (box.classList.contains("lanstage-slot--in")) return true;
  const transform = getComputedStyle(box).transform;
  if (transform === "" || transform === "none") return false;
  const m = /^matrix\(([^)]*)\)$/.exec(transform);
  if (m === null) return true;
  const [a, b, c, d, e, f] = (m[1] ?? "").split(",").map(Number);
  return !(a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0);
}

/** Boxes whose move is being waited for (fitMilestoneNames). */
const waiting = new WeakSet<HTMLElement>();

/**
 * The fit once the box's own move ends, not a tick up to a second later: a shot taken once the
 * screen is still would find the names unfitted. A move not begun yet is the next tick's.
 */
function fitAfterMove(box: HTMLElement, root: ParentNode): void {
  if (waiting.has(box) || typeof box.getAnimations !== "function") return;
  const moves = box
    .getAnimations()
    .filter((a) => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity);
  if (moves.length === 0) return;
  waiting.add(box);
  void Promise.allSettled(moves.map((a) => a.finished)).then(() => {
    waiting.delete(box);
    fitMilestoneNames(root);
  });
}

export function fitMilestoneNames(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>(FULL)) {
    if (box.clientHeight === 0) continue;
    // Fit it, and key it, once it is at rest: the key holds no transform (#1644).
    if (moving(box)) {
      fitAfterMove(box, root);
      continue;
    }
    const parts = NAMES.flatMap((sel) => [...box.querySelectorAll<HTMLElement>(sel)]);
    const key = `${String(box.clientWidth)}x${String(box.clientHeight)}:${measureEpoch()}:${parts.map((p) => p.textContent).join("|")}`;
    if (box.dataset.namesFit === key) continue;
    for (const part of parts) part.style.removeProperty("font-size");
    for (const part of parts) {
      const size = parseFloat(getComputedStyle(part).fontSize);
      for (const step of STEPS) {
        if (step < 1) part.style.fontSize = `${String(size * step)}px`;
        const { lines, cut } = linesOf(part);
        if (lines <= 2 && !cut && (lines === 1 || !pastFoot(box))) break;
      }
    }
    box.dataset.namesFit = key;
  }
}

export function fitSlamName(root: ParentNode): void {
  for (const name of root.querySelectorAll<HTMLElement>(SLAM_NAME)) {
    if (name.clientWidth === 0) continue;
    const key = `${String(name.clientWidth)}:${measureEpoch()}:${name.textContent}`;
    if (name.dataset.fit === key) continue;
    name.style.removeProperty("font-size");
    delete name.dataset.whole;
    const size = parseFloat(getComputedStyle(name).fontSize);
    for (const step of SLAM_STEPS) {
      if (step < 1) name.style.fontSize = `${String(size * step)}px`;
      if (!textCut(name)) break;
    }
    if (!textCut(name)) name.dataset.whole = "";
    name.dataset.fit = key;
  }
}
