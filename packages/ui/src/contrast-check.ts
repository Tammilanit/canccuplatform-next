/// <reference lib="dom" />
/**
 * The organiser pages' contrast check (#1600), run in the browser on a rendered page: every text
 * against what it sits on, at `text`:1 (WCAG 2.2: 4.5, or 7 in high contrast; large text a step
 * lower, 3 or 4.5), and every control's edge, its border or else its own fill (a slider's accent
 * colour), at 3:1 against the ground around it. packages/ui's browser test runs it on the shell's
 * parts in each look, and the demo stack's shots of organiser pages in each look evaluate it in
 * the page. It closes over nothing, since Playwright sends a function's text alone. A text over a
 * picture or a gradient has no one ground to measure and is left out, as is a disabled control
 * (WCAG exempts it) and a progress or meter's fallback text. Faded text (`opacity` on it or an
 * ancestor) is measured as faded (#1642).
 */
export function contrastProblems(text: number, doc: Document = document): string[] {
  const canvas = doc.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx === null) return ["no canvas to read colours with"];
  // Any CSS colour (rgb, oklab, color-mix's results) as sRGB 0–255 and alpha 0–1.
  const rgba = (value: string): number[] => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top: number[], under: number[]): number[] => {
    const a = top[3] ?? 1;
    return [0, 1, 2].map((i) => (top[i] ?? 0) * a + (under[i] ?? 0) * (1 - a)).concat(1);
  };
  const lum = (c: number[]): number => {
    const [r = 0, g = 0, b = 0] = c.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: number[], b: number[]): number => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
  };
  const view = doc.defaultView;
  if (view === null) return ["no window"];
  // What an element sits on: its own fill and those under it, or null over a picture.
  const ground = (start: Element | null): number[] | null => {
    const layers: number[][] = [];
    for (let e = start; e !== null; e = e.parentElement) {
      const s = view.getComputedStyle(e);
      if (s.backgroundImage !== "none") return null;
      const fill = rgba(s.backgroundColor);
      if ((fill[3] ?? 0) > 0) layers.push(fill);
      if ((fill[3] ?? 0) >= 1) break;
    }
    let seen = rgba(view.getComputedStyle(doc.documentElement).backgroundColor);
    if ((seen[3] ?? 0) < 1) seen = [255, 255, 255, 1];
    for (const layer of layers.reverse()) seen = over(layer, seen);
    return seen;
  };
  const shown = (e: Element): boolean => {
    const box = e.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return false;
    for (let a: Element | null = e; a !== null; a = a.parentElement) {
      const s = view.getComputedStyle(a);
      if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) === 0)
        return false;
    }
    return true;
  };
  // An element's opacity fades everything in it, its text too, and its ancestors' fade it again.
  const fade = (e: Element): number => {
    let alpha = 1;
    for (let a: Element | null = e; a !== null; a = a.parentElement)
      alpha *= Number(view.getComputedStyle(a).opacity);
    return alpha;
  };
  const name = (e: Element): string => {
    const words = e.textContent.trim().replace(/\s+/g, " ").slice(0, 40);
    const cls = e.getAttribute("class")?.split(" ")[0];
    return `${e.tagName.toLowerCase()}${cls ? `.${cls}` : ""} "${words}"`;
  };
  const problems: string[] = [];
  for (const e of Array.from(doc.body.querySelectorAll("*"))) {
    const own = Array.from(e.childNodes).some(
      (n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "",
    );
    // A progress or meter's text is fallback content, never drawn; the bar's own test is by pixels.
    if (!own || !shown(e) || e.closest(":disabled, [aria-disabled='true'], progress, meter"))
      continue;
    const under = ground(e);
    if (under === null) continue;
    const s = view.getComputedStyle(e);
    const size = parseFloat(s.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
    const need = large ? (text >= 7 ? 4.5 : 3) : text;
    const [r = 0, g = 0, b = 0, a = 1] = rgba(s.color);
    const seen = ratio(over([r, g, b, a * fade(e)], under), under);
    if (seen < need - 0.005)
      problems.push(`${name(e)}: text ${seen.toFixed(2)}:1, under ${need}:1`);
  }
  const controls =
    "input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea, .lanstage-button";
  for (const e of Array.from(doc.body.querySelectorAll(controls))) {
    if (!shown(e) || e.matches(":disabled")) continue;
    const around = ground(e.parentElement);
    if (around === null) continue;
    const s = view.getComputedStyle(e);
    // A slider's box is not what shows: the browser draws its thumb and filled track in the
    // accent colour, which then is its edge.
    if (e.matches("input[type=range]")) {
      if (s.accentColor === "auto") problems.push(`${name(e)}: no accent colour to see it by`);
      else {
        const seen = ratio(over(rgba(s.accentColor), around), around);
        if (seen < 2.995) problems.push(`${name(e)}: accent ${seen.toFixed(2)}:1, under 3:1`);
      }
      continue;
    }
    const fill = over(rgba(s.backgroundColor), around);
    if (ratio(fill, around) >= 3) continue;
    const width = parseFloat(s.borderTopWidth);
    const edge = rgba(s.borderTopColor);
    // A control drawn as text alone (a ghost button) has no edge to see.
    if ((width === 0 || (edge[3] ?? 0) === 0) && (rgba(s.backgroundColor)[3] ?? 0) === 0) continue;
    const seen = width > 0 ? ratio(over(edge, around), around) : 1;
    if (seen < 2.995) problems.push(`${name(e)}: edge ${seen.toFixed(2)}:1, under 3:1`);
  }
  return problems;
}
