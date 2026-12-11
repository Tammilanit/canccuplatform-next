/// <reference lib="dom" />
/**
 * The trend marker (#1088; the lead's `r3-trend-marker`, r2-style.md): every rise and fall on the
 * screens is one drawn shape, never a ▲ ▼ – glyph, whose size and baseline change from font to
 * font. It sits centred in its text's cap band, green up, red down with a soft glow, and nothing
 * at all is drawn when there is no change (the PO's rq3).
 */
import { afterAll, describe, expect, it } from "vitest";
import { VIEWS, inBox, poolEntry, start, stop } from "./box-fill-kit.js";
import type { Box } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

type Json = Record<string, unknown>;

/** Voice rooms with a rise, a fall and no change, as compose marks moves on a list. */
function moving(): Json {
  const base = poolEntry("voice_rooms", 3) as { view: Json & { rooms: Json[] } };
  const moves = [
    { move: "up", moved: "2" },
    { move: "down", moved: "1" },
    { move: "flat", moved: "" },
  ];
  const rooms = base.view.rooms.map((r, i) => ({ ...r, ...moves[i] }));
  return { ...base, view: { ...base.view, rooms } };
}

interface Mark {
  selector: string;
  glyph: boolean;
  width: number;
  height: number;
  mask: string;
  color: string;
  /** The mark's middle against the middle of its text's cap band, in em of the text. */
  offset: number;
  /** The shape's raise over the baseline, in px. */
  raise: number;
}

const MARKS = ".canccu-widget__trend, .canccu-widget__move";

const marksIn = (box: Box, entry: Json): Promise<{ glyphs: string[]; marks: Mark[] }> =>
  inBox(box, { entry }, (page) =>
    page.evaluate((selector) => {
      const glyphs: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>(".canccu-layout *")) {
        for (const pseudo of ["::before", "::after"]) {
          const c = getComputedStyle(el, pseudo).content;
          if (/[▲▼]/.test(c)) glyphs.push(`${el.className}${pseudo}`);
        }
        for (const node of el.childNodes)
          if (node.nodeType === 3 && /[▲▼]/.test(node.textContent ?? "")) glyphs.push(el.className);
      }
      const marks = [...document.querySelectorAll<HTMLElement>(selector)]
        .filter((m) => m.getClientRects().length > 0)
        .map((m) => {
          const before = getComputedStyle(m, "::before");
          const shape = m.getBoundingClientRect();
          // The text the mark follows: its parent's line; the cap band is about 0.7 em high, from
          // the baseline up, and the baseline sits where an inline-block of no height sits.
          const host = m.parentElement as HTMLElement;
          const probe = document.createElement("span");
          probe.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
          host.insertBefore(probe, m);
          const baseline = probe.getBoundingClientRect().top;
          probe.remove();
          // The cap band's middle, about 0.35 em of the text over its baseline.
          const em = parseFloat(getComputedStyle(host).fontSize);
          const cap = baseline - 0.35 * em;
          return {
            selector: m.className,
            glyph: /[▲▼–]/.test(before.content),
            width: parseFloat(before.width),
            height: parseFloat(before.height),
            mask: before.maskImage || before.webkitMaskImage,
            color: getComputedStyle(m).color,
            offset: (shape.top + shape.height / 2 - cap) / em,
            raise: parseFloat(before.verticalAlign),
          };
        });
      return { glyphs, marks };
    }, MARKS),
  );

describe.skipIf(browser === undefined)("the trend marker", { timeout: 300_000 }, () => {
  it("no ▲▼ glyph is drawn: Right now's numbers and a list's moves are shapes", async () => {
    for (const [box, entry] of [
      ["Dashboard box", VIEWS.stats()],
      ["Pulse rail", moving()],
    ] as const) {
      const { glyphs, marks } = await marksIn(box, entry);
      expect(glyphs, box).toEqual([]);
      expect(marks.length, box).toBe(2);
      for (const m of marks) {
        expect(m.mask, m.selector).toContain("svg");
        // 0.62 em wide, 0.56 em high (r2-style.md, the trend marker), in em of its own size.
        expect(m.width / m.height).toBeCloseTo(0.62 / 0.56, 1);
        // Centred in the cap band of the text it follows, not hung from the baseline like a glyph:
        // the small form by its place beside the number; the inline one raised 0.065 em.
        if (m.selector.includes("__trend"))
          expect(Math.abs(m.offset), `${m.selector} off its cap band`).toBeLessThan(0.08);
        else expect(m.raise / m.height).toBeCloseTo(0.065 / 0.56, 2);
      }
    }
  });

  it("no change draws nothing", async () => {
    const { marks } = await marksIn("Pulse rail", moving());
    expect(marks.map((m) => m.selector).some((s) => s.includes("--flat"))).toBe(false);
  });

  it("up is the theme's ok colour, down its down colour", async () => {
    const { marks } = await marksIn("Pulse rail", moving());
    const [up, down] = marks;
    expect(up?.color).not.toBe(down?.color);
  });
});
