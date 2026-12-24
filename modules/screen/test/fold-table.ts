/// <reference lib="dom" />
/**
 * The lists that fold rows, drawn from a table of states rather than one state a test (#1566):
 * each fix of the run of show's fold (rows-fit.ts, run-of-show-next.css) tested the one state that
 * broke, and the next state broke later. Here every combination is drawn in each box the living
 * layout gives the list, on one page a box and look: each state a fresh screen, its entrances
 * ended, then checked in the page (fold-checks.ts).
 */
import { readFile } from "node:fs/promises";
import type { Browser, Page } from "playwright-core";
import { bundle, launch, plainCss, themeCss } from "./player-browser.js";
import type { Bundle } from "./player-browser.js";
import { drawAndCheck } from "./fold-checks.js";
import type { Kind } from "./fold-checks.js";

type Json = Record<string, unknown>;
interface Region extends Json {
  id: string;
  area: Json;
}
export interface State extends Json {
  time: string;
  regions: Region[];
}

const STATES = JSON.parse(
  await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8"),
) as { landscape: State; portrait: State };

/**
 * The boxes the living layout's shapes give a list (compose/layouts.ts, layouts-living.ts), each in
 * its shape's layout: One big's hero and rail, Busy's hero (wide) and one of its small boxes, and
 * One big on its side's rail, whose rows stand side by side (wall.css).
 */
export const BOXES = {
  hero: { layout: "pulse", id: "hero", role: "hero", area: [1, 2, 8, 10] },
  wide: { layout: "busy", id: "hero", role: "hero", area: [1, 2, 8, 6] },
  rail: { layout: "pulse", id: "rail", role: "rail", area: [9, 2, 4, 6] },
  small: { layout: "busy", id: "top_games", role: null, area: [9, 8, 4, 4] },
  side: { layout: "pulse_portrait", id: "rail", role: "rail", area: [1, 9, 6, 3] },
} as const;
export type Box = keyof typeof BOXES;

/** The fixture's screen with only its header, its ticker and `widget` in `box`. */
export function stateIn(box: Box, widget: string, view: Json, time: string): State {
  const shape = BOXES[box];
  const portrait = shape.layout.endsWith("_portrait");
  const base = structuredClone(portrait ? STATES.portrait : STATES.landscape);
  base.layout = { ...(base.layout as Json), id: shape.layout };
  const kept = base.regions.filter((r) => ["header", "header-2", "ticker", "_full", "_overlay"].includes(r.id)); // prettier-ignore
  const [column, row, columns, rows] = shape.area;
  const region = {
    id: shape.id,
    role: shape.role,
    area: { column, row, columns, rows },
    layer: 0,
    rotation: "sequence",
    order: [0],
    cycle_started_at: time,
    indicator: "line",
    idle: "logo",
    idle_view: null,
    widgets: [{ widget, template: null, embed: null, dwell_seconds: 3600, stale_after_seconds: null, view: { qr: null, stale: false, empty: false, ...view } }], // prettier-ignore
    claim: null,
  };
  return { ...base, time, regions: [...kept.filter((r) => r.id !== "_full" && r.id !== "_overlay"), region, ...kept.filter((r) => r.id === "_full" || r.id === "_overlay")] }; // prettier-ignore
}

const PAIRS = new URL("../../theming/fonts/", import.meta.url);
const THEMES = new URL("../../../events/demo/themes/", import.meta.url);

interface Face {
  weight: number;
  file: string;
  size_adjust?: number;
}
type Pair = Record<"heading" | "body", { family: string; faces: Face[] }>;

/** A platform font pair as theming serves it (font-pairs.ts): its faces, display = heading. */
async function pairCss(id: string): Promise<string> {
  const pair = JSON.parse(await readFile(new URL(`${id}/pair.json`, PAIRS), "utf8")) as Pair;
  const faces = await Promise.all(
    [pair.heading, pair.body].flatMap((f) =>
      f.faces.map(async (face) => {
        const bytes = await readFile(new URL(`${id}/${face.file}`, PAIRS));
        const adjust = face.size_adjust === undefined ? "" : `size-adjust:${String(face.size_adjust)}%;`; // prettier-ignore
        return `@font-face{font-family:"${f.family}";font-weight:${String(face.weight)};${adjust}src:url(data:font/woff2;base64,${bytes.toString("base64")})}`;
      }),
    ),
  );
  const [h, b] = [pair.heading.family, pair.body.family];
  return `${faces.join("")}:root{--lanstage-font-heading:"${h}";--lanstage-font-display:"${h}";--lanstage-font-body:"${b}"}`;
}

/** A theme's own font files (theme.yaml `fonts`) and its token families (`brand.fonts`). */
async function ownFontsCss(theme: string, yaml: string): Promise<string> {
  const files = [...yaml.matchAll(/- family: (.+)\n\s+weight: (\d+)\n\s+style: \w+\n\s+file: (\S+)/g)]; // prettier-ignore
  const faces = await Promise.all(
    files.map(async ([, family = "", weight = "", file = ""]) => {
      const bytes = await readFile(new URL(`${theme}/${file}`, THEMES));
      return `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${bytes.toString("base64")})}`;
    }),
  );
  const brand = yaml.slice(yaml.indexOf("  fonts:\n"));
  const vars = ["body", "heading", "display"].map(
    (k) => `--lanstage-font-${k}:"${new RegExp(`^ {4}${k}: (.+)$`, "m").exec(brand)?.[1] ?? ""}"`,
  );
  return `${faces.join("")}:root{${vars.join(";")}}`;
}

/** A demo preset's colours, box opacity and corners as theming serves them, from theme.yaml. */
function tokensOf(yaml: string): string {
  const colours = [...yaml.matchAll(/^ {4}(\w+): "(#[0-9a-f]{6})"$/gim)].map(
    ([, key = "", value = ""]) => `--lanstage-color-${key.replaceAll("_", "-")}:${value}`,
  );
  const opacity = /^ {2}box_opacity: ([\d.]+)$/m.exec(yaml)?.[1];
  if (opacity !== undefined) colours.push(`--lanstage-box-opacity:${opacity}`);
  return `:root{${colours.join(";")}}`;
}

/** The CSS files each demo theme serves (events/demo/themes/<theme>/css). */
const THEME_FILES: Readonly<Record<string, string[]>> = {
  "level-up": ["base.css", "cards.css", "widgets.css"],
  synthwave: ["synthwave.css"],
  arcade: ["arcade.css"],
  esports: ["esports.css"],
  terminal: ["theme.css"],
  "cozy-lan": [],
  daylight: [],
};
export const OTHER_THEMES = Object.keys(THEME_FILES);

/**
 * The looks: the default theme in one pinned face (the screen's `system-ui` is another face on
 * each machine), the default theme in the widest demo face (Arcade's Press Start 2P, a whole em a
 * figure), and each other demo theme with its tokens, its CSS and its fonts.
 */
export async function lookCss(look: string): Promise<string> {
  if (look === "default") return plainCss();
  if (look === "widest") return pairCss("press-jersey");
  const yaml = await readFile(new URL(`${look}/theme.yaml`, THEMES), "utf8");
  const pair = /^ {2}font_pair: (\S+)$/m.exec(yaml)?.[1];
  const fonts = pair === undefined ? await ownFontsCss(look, yaml) : await pairCss(pair);
  const files = THEME_FILES[look] ?? [];
  return fonts + tokensOf(yaml) + (files.length === 0 ? "" : await themeCss(look, files));
}

/** One state of the table: its name in a failure, the state drawn and what the check expects. */
export interface Case {
  key: string;
  state: State;
  expect: Json;
}

let browser: Browser | undefined;
let code: Bundle | undefined;

/** Chromium and the player's bundle, once; undefined where no browser starts. */
export async function start(): Promise<Browser | undefined> {
  browser ??= await launch();
  if (browser !== undefined) code ??= await bundle();
  return browser;
}

export async function stop(): Promise<void> {
  await browser?.close();
  browser = undefined;
}

/** A page of the box's size with the player's code and `css`, its server clock at `nowMs`. */
async function tablePage(box: Box, css: string, nowMs: number): Promise<Page> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const portrait = BOXES[box].layout.endsWith("_portrait");
  const size = portrait ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
  const page = await browser.newPage({ viewport: size });
  await page.setContent(
    `<!doctype html><html><head><style>${code.css}</style><style>${css}</style></head>` +
      '<body class="lanstage-surface--screen"></body></html>',
  );
  await page.addScriptTag({ content: code.js });
  await page.evaluate((now) => {
    (window as unknown as { lanstageNow: number }).lanstageNow = now;
  }, nowMs);
  return page;
}

/** Every case drawn in `box` in `look` on one page; the problems found, each named by its case. */
async function problemsIn(
  kind: Kind,
  box: Box,
  css: string,
  cases: readonly Case[],
  nowMs: number,
): Promise<string[]> {
  const page = await tablePage(box, css, nowMs);
  try {
    const found = await page.evaluate(drawAndCheck, {
      kind,
      id: BOXES[box].id,
      nowMs,
      cases: cases.map((c) => ({ key: c.key, state: c.state, expect: c.expect })),
    });
    return found.map((p) => `${box} · ${p}`);
  } finally {
    await page.close();
  }
}

/** The cases `casesIn` gives each box, drawn in `look`, every box on a page of its own at once. */
export async function problemsOf(
  kind: Kind,
  look: string,
  casesIn: (box: Box) => readonly Case[],
  nowMs: number,
): Promise<string[]> {
  const css = await lookCss(look);
  const boxes = Object.keys(BOXES) as Box[];
  const found = (await Promise.all(boxes.map((box) => problemsIn(kind, box, css, casesIn(box), nowMs)))).flat(); // prettier-ignore
  return found.map((p) => `${look} · ${p}`);
}
