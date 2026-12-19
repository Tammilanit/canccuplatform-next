/// <reference lib="dom" />
/**
 * A portrait box grows its type only while its text stays inside its padding (#1023): Terminal's
 * card padding is a rem, and its portrait rail, grown a third, set its next item's "Board games
 * corner" and "Café" 2 px from the card's edge, which the layout guard fails. In Chromium, with
 * Terminal's fonts, tokens and CSS, on the run of show the demo stack's portrait rail drew.
 * Since #1030 (plan D5) a portrait box no longer grows its type; its text still stays inside its
 * padding.
 */
import { readFile } from "node:fs/promises";
import { layoutProblems, screenStill } from "@lanstage/ui/layout-guard.js";
import type { LayoutProblem } from "@lanstage/ui/layout-guard.js";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, fontFace, launch, screenPage, themeCss } from "./player-browser.js";

interface State {
  time: string;
  regions: { id: string; widgets: { view: Record<string, unknown> }[] }[];
}
const { portrait } = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { portrait: State };
const T = Date.parse(portrait.time);
const at = (hours: number) => new Date(T + hours * 3_600_000).toISOString();
const row = (id: string, name: string, state: string, from: number, to: number, texts: string[]) => ({
  id, name, state, starts_text: texts[0], ends_text: texts[1], starts_at: at(from), ends_at: at(to),
  delay_minutes: 0, location: "Café", kind: "activity",
}); // prettier-ignore
/**
 * The stack's portrait rail: dinner now, then the board games and the quiz, all in the café; with
 * no statistics for Right now, the rail takes its rows too (968 × 554 at 1080 × 1920), and its
 * turn marks under the run of show (it turns to a countdown).
 */
const STATE = {
  ...portrait,
  regions: portrait.regions
    .filter((r) => r.id !== "right_now")
    .map(
      (r) =>
    r.id !== "rail"
      ? r
      : { ...r, area: { column: 1, row: 9, columns: 6, rows: 5 }, widgets: r.widgets.map((w, i) => i > 0 ? w : ({ ...w, view: { ...w.view,
          items: [row("it_1", "Dinner", "now", -1, 1, ["01:19", "02:25"])],
          later: [row("it_2", "Board games corner", "next", 1.5, 3, ["03:00", "04:30"]), row("it_3", "Pub quiz", "next", 2.5, 3.5, ["04:00", "05:00"])],
        } })) }, // prettier-ignore
    ),
};

/** Terminal as a screen gets it: Barlow, its tokens (a rem of padding) and its CSS. */
async function terminalCss(): Promise<string> {
  const faces = await Promise.all([
    fontFace("terminal", "barlow-semi-condensed-500.woff2", "Barlow Semi Condensed"),
    fontFace("terminal", "barlow-semi-condensed-600.woff2", "Barlow Semi Condensed"),
  ]);
  const bold = faces[1].replace("{font-family", "{font-weight:600;font-family");
  const tokens =
    ':root{--lanstage-font-body:"Barlow Semi Condensed";--lanstage-font-heading:"Barlow Semi Condensed";' +
    '--lanstage-font-display:"Barlow Semi Condensed";--lanstage-radius:0px;--lanstage-border-width:2px;' +
    "--lanstage-gap:1rem;--lanstage-safe-inset:56px;--lanstage-color-border:#00d8d8;--lanstage-color-surface:#1b1b1b;" +
    "--lanstage-color-background:#121212;--lanstage-color-text:#d8d8d8;--lanstage-color-primary:#00d8d8}";
  return faces[0] + bold + tokens + (await themeCss("terminal", ["theme.css"]));
}

const inPage: () => LayoutProblem[] = layoutProblems;
const still: () => boolean = screenStill;
const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

/** Each text's distance past its card's content box (inside the padding), in px; 0 when inside. */
const intoPadding = () => {
  const w = document.querySelector<HTMLElement>(".lanstage-region--rail > .lanstage-widget.lanstage-is-active");
  if (w === null) return [-1];
  const b = w.getBoundingClientRect();
  const s = getComputedStyle(w);
  const px = (v: string) => parseFloat(v) || 0;
  const [left, right] = [b.left + px(s.borderLeftWidth) + px(s.paddingLeft), b.right - px(s.borderRightWidth) - px(s.paddingRight)];
  return [...w.querySelectorAll("*")]
    .filter((e) => e.getClientRects().length > 0 && [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== ""))
    .map((e) => { const r = e.getBoundingClientRect(); return Math.round(Math.max(0, left - r.left, r.right - right)); });
}; // prettier-ignore

describe.skipIf(browser === undefined)("a grown portrait box", { timeout: 120_000 }, () => {
  it("keeps its text inside its padding under Terminal", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const p = await screenPage(browser, code, [1080, 1920], T, await terminalCss());
    await draw(p, STATE);
    await p.waitForFunction(still, undefined, { timeout: 20_000, polling: 250 });
    await draw(p, STATE);
    const problems = (await p.evaluate(inPage)).filter((x) => x.box === "rail");
    const grown = await p.$eval(
      ".lanstage-region--rail > .lanstage-widget",
      (w) => w.dataset.growStep,
    );
    await p.close();
    expect(problems).toEqual([]);
    // #1030 (plan D5): portrait takes the type scale as landscape does, so no box grows its type.
    expect(grown).toBeUndefined();
  });

  it("grows no text into a wide padding", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const wide = "@layer lanstage-theme{.lanstage-surface--screen .lanstage-region--rail>.lanstage-widget{padding-right:200px}}"; // prettier-ignore
    const p = await screenPage(browser, code, [1080, 1920], T, (await terminalCss()) + wide);
    await draw(p, STATE);
    await p.waitForFunction(still, undefined, { timeout: 20_000, polling: 250 });
    await draw(p, STATE);
    const past = await p.evaluate(intoPadding);
    await p.close();
    expect(past.filter((d) => d > 1)).toEqual([]);
  });
});
