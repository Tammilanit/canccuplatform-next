/// <reference lib="dom" />
/**
 * The run of show's Hours page in the narrowest box it takes (#1419; run-of-show.ts `roomy`: a
 * third of the screen each way, the pool's floor for the coming hours): no item's name or bar is
 * drawn over an hour's time, and no two bars overlap. Frame r6-02's rail drew "Warm-up" over the
 * last hour and its bar over the first's, the stair's second row on the axis.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { timelineFields } from "../src/compose/timeline.js";
import { unitsWide } from "../src/compose/layouts.js";
import type { Layout } from "../src/compose/layouts.js";
import {
  bundle,
  draw,
  launch,
  plainCss,
  screenPage,
  synthwaveCss,
  tick,
} from "./player-browser.js";

interface Area {
  column: number;
  row: number;
  columns: number;
  rows: number;
}
interface Fixture {
  time: string;
  tenant: { time_zone: string };
  layout: Layout;
  regions: { id: string; area: Area; order: number[]; rotation: string; widgets: unknown[] }[];
}

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { landscape: Fixture; portrait: Fixture };

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const MIN = 60_000;
/** Frame r6-02's evening (test/stack/redesign-frames.mjs): its first two bars share the hours. */
const EVENING: [string, string, number, number][] = [
  ["Last call", "activity", 12, 40],
  ["Warm-up", "activity", 22, 50],
  ["Demo Arena 2v2", "tournament", 42, 90],
  ["Quiet hours", "quiet_hours", 120, 360],
];

/** What the Hours page draws: each text and bar, and the hours' times shown. */
interface Drawn {
  form: string;
  hours: DOMRectLike[];
  /** The heading and, beside it, the stair's "next N h" (timeline-stair.css). */
  heading: (DOMRectLike & { text: string })[];
  names: (DOMRectLike & { text: string })[];
  bars: DOMRectLike[];
}
interface DOMRectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

async function hoursIn(
  orientation: "landscape" | "portrait",
  area: Area,
  theme: "synthwave" | "default",
): Promise<Drawn> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = structuredClone(STATES[orientation]);
  const now = Date.parse(state.time);
  const zone = state.tenant.time_zone;
  const time = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.parse(iso)); // prettier-ignore
  const iso = (m: number) => new Date(now + m * MIN).toISOString();
  const agenda = EVENING.map(([title, kind, from, to], n) => ({
    id: `it_${String(n)}`, title, kind, starts_at: iso(from), ends_at: iso(to), delay_minutes: 0,
    location: null, visibility: "public", status: "scheduled", zone: null,
  })); // prettier-ignore
  const line = timelineFields(agenda, {
    nowMs: now,
    timeZone: zone,
    zoneKey: undefined,
    unitsWide: unitsWide(area, state.layout),
    orders: [],
    time,
  });
  if (line === null) throw new Error("the evening left the coming hours empty");
  const row = (n: number) => ({
    id: `it_${String(n)}`, name: EVENING[n]?.[0], state: "next", state_text: "Next", starts_text: time(iso(EVENING[n]?.[2] ?? 0)),
    ends_text: time(iso(EVENING[n]?.[3] ?? 0)), starts_at: iso(EVENING[n]?.[2] ?? 0), ends_at: iso(EVENING[n]?.[3] ?? 0),
    delay_minutes: 0, location: null, kind: EVENING[n]?.[1],
  }); // prettier-ignore
  const view = {
    title: "Run of show", heading: "Run of show", page: "Next",
    pages: [{ state: "on" }, { state: "off" }],
    items: [row(0)], later: [row(1), row(2)],
    hours: { ...line, page: "Hours", pages: [{ state: "off" }, { state: "on" }] },
  }; // prettier-ignore
  const rail = state.regions.find((r) => r.id === "rail");
  if (rail === undefined) throw new Error("the fixture has no rail");
  rail.area = area;
  rail.rotation = "sequence";
  rail.order = [0];
  rail.widgets = [
    {
      widget: "agenda_now",
      template: null,
      embed: null,
      dwell_seconds: 3600,
      stale_after_seconds: null,
      view: { qr: null, stale: false, empty: false, ...view },
    },
  ];
  // The box alone where it stands: the boxes it would lie over leave, the layers stay.
  const apart = (a: Area) =>
    a.column + a.columns <= area.column || area.column + area.columns <= a.column ||
    a.row + a.rows <= area.row || area.row + area.rows <= a.row; // prettier-ignore
  state.regions = state.regions.filter((r) => r === rail || r.id.startsWith("_") || apart(r.area));
  const size: [number, number] = orientation === "landscape" ? [1920, 1080] : [1080, 1920];
  const page = await screenPage(browser, code, size, now, theme === "synthwave" ? await synthwaveCss() : await plainCss()); // prettier-ignore
  try {
    await draw(page, state);
    // To the Hours page (run-of-show.ts: Next 12 s, then Hours 10 s), its fits made.
    await tick(page, ((12_000 - (now % 22_000) + 22_000) % 22_000) + 2_000);
    await tick(page, 1_000);
    return await page.evaluate(() => {
      const widget = document.querySelector<HTMLElement>(
        ".lanstage-region--rail .lanstage-widget--agenda_timeline",
      );
      if (widget === null) throw new Error("the Hours page was not drawn");
      const shown = (e: Element) =>
        getComputedStyle(e).display !== "none" &&
        getComputedStyle(e).visibility !== "hidden" &&
        e.getClientRects().length > 0;
      const rect = (r: DOMRect) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
      /** Where an element's text is drawn, not its box: a label's box runs on past its name. */
      const text = (e: Element) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        return rect(range.getBoundingClientRect());
      };
      const hours = [...widget.querySelectorAll(".lanstage-widget__tick")]
        .filter((t) => shown(t) && !t.classList.contains("lanstage-widget__tick--off"))
        .map(text);
      const names = [
        ...widget.querySelectorAll(".lanstage-widget__stair-label, .lanstage-widget__span .lanstage-widget__name, .lanstage-widget__slot .lanstage-widget__name"), // prettier-ignore
      ]
        .filter(shown)
        .map((e) => ({ ...text(e), text: e.textContent }));
      const bars = [...widget.querySelectorAll(".lanstage-widget__block")]
        .filter(shown)
        .map((e) => rect(e.getBoundingClientRect()));
      const heading = [
        ...widget.querySelectorAll(".lanstage-widget__title, .lanstage-widget__span-text"),
      ]
        .filter(shown)
        .map((e) => ({ ...text(e), text: e.textContent }));
      return { form: widget.dataset.form ?? "line", hours, heading, names, bars };
    });
  } finally {
    await page.close();
  }
}

/** Whether two rectangles share more than a pixel's sliver. */
const meet = (a: DOMRectLike, b: DOMRectLike): boolean =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

/**
 * The overlaps drawn: a name or a bar over an hour's time, two bars over each other, the span
 * over the heading.
 */
function overlaps(d: Drawn): string[] {
  const found: string[] = [];
  for (const [h, hour] of d.hours.entries()) {
    for (const n of d.names) if (meet(n, hour)) found.push(`"${n.text}" over hour ${String(h)}`);
    for (const [b, bar] of d.bars.entries())
      if (meet(bar, hour)) found.push(`bar ${String(b)} over hour ${String(h)}`);
  }
  for (const [a, bar] of d.bars.entries())
    for (const [b, other] of d.bars.entries())
      if (b > a && meet(bar, other)) found.push(`bar ${String(a)} over bar ${String(b)}`);
  const [title, span] = d.heading;
  if (title !== undefined && span !== undefined && meet(title, span))
    found.push(`"${span.text}" over "${title.text}"`);
  return found;
}

describe.skipIf(browser === undefined)(
  "the run of show's Hours page in its narrowest box",
  { timeout: 60_000 },
  () => {
    // 640 × 360 of 1920 × 1080: four of the twelve columns, four of the twelve rows.
    const LANDSCAPE = { column: 9, row: 8, columns: 4, rows: 4 };
    // 360 × 720 of 1080 × 1920: two of the six columns, six of the sixteen rows.
    const PORTRAIT = { column: 1, row: 9, columns: 2, rows: 6 };
    // Synthwave's type is the largest of the demo themes: frame r6-02's.
    it.each([
      ["landscape", "synthwave", LANDSCAPE],
      ["landscape", "default", LANDSCAPE],
      ["portrait", "synthwave", PORTRAIT],
      ["portrait", "default", PORTRAIT],
    ] as const)("draws no name or bar over another in %s, %s", async (orientation, theme, area) => {
      const d = await hoursIn(orientation, area, theme);
      // The page drew its items, on the line with its hours or as the day schedule (#981): an
      // empty page would pass by drawing nothing.
      expect(d.names.length).toBeGreaterThanOrEqual(1);
      if (d.form !== "list") expect(d.hours.length).toBeGreaterThanOrEqual(2);
      expect(overlaps(d)).toEqual([]);
    });
  },
);
