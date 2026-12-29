/// <reference lib="dom" />
/**
 * The Scenes editor in Chromium (#1705): every scene an event can hold opens, sends back exactly
 * what is stored and reads the same; the pickers pick with no typing; the editor sits beside the
 * list on a PC and is a page of its own on a phone. The page is the server's own view, and the
 * form is read as the browser sends it (FormData).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import type { LayoutChoice } from "../src/cues/screen.js";
import { sceneFromForm } from "../src/scene-form.js";
import type { Raw } from "../src/scene-form.js";
import { scenesPageView } from "../src/scene-views.js";
import { whenWords } from "../src/scene-words.js";
import { PRESETS } from "../src/scenes.js";
import type { Scene } from "../src/scenes.js";
import { launch } from "./chromium.js";

const browser = await launch();
const file = (url: URL | string) => readFileSync(url, "utf8");
const css = [
  file(createRequire(import.meta.url).resolve("@lanstage/ui/ui.css")),
  ...["moments", "organiser", "on-air", "scenes", "scene-editor"].map((n) =>
    file(new URL(`../static/${n}.css`, import.meta.url)),
  ),
].join("\n");
const script = file(new URL("../static/moments.js", import.meta.url));
// The shell's own, so Delete waits with Undo as on the real page.
const undo = file(createRequire(import.meta.url).resolve("@lanstage/ui/undo.js"));
const ORIGIN = "http://moments.test";

const ZONES = ["main", "stage"];
const NAMES: Record<string, string> = { main: "Main hall", stage: "Stage" };
const zoneName = (z: string) => NAMES[z] ?? z;
const KINDS = [
  { key: "doors", name: "Doors" },
  { key: "ceremony", name: "Ceremony" },
  { key: "tournament", name: "Tournament" },
  { key: "quiet_hours", name: "Quiet hours" },
];
const layout = (id: string, name: string, aspect = "16:9"): LayoutChoice => ({
  id,
  name,
  aspect,
  grid: { columns: 2, rows: 2 },
  areas: [
    { column: 1, row: 1, columns: 1, rows: 2 },
    { column: 2, row: 1, columns: 1, rows: 1 },
  ],
});
const LAYOUTS = [
  layout("pulse", "One big"),
  layout("dashboard", "Six boxes"),
  layout("pulse_portrait", "One big, on its side", "9:16"),
  layout("arcade_wall", "Arcade wall"),
];

/** Every field set, in orders the form must keep, and things the event no longer has. */
const FULL: Scene = {
  key: "late",
  name: "Late show",
  preset: "peak",
  zones: ["stage", "gone_zone", "main"],
  when: [
    { type: "presence", over: 10, under: 400 },
    { type: "agenda", kinds: ["tournament", "ceremony"], starts_within_minutes: 30 },
    { type: "time", from: "22:00", to: "03:00" },
    { type: "checkins", over: 40 },
    { type: "games" },
    { type: "crew", minutes: 45 },
    { type: "agenda", kinds: ["cosplay"] },
    { type: "presence", under: 5 },
  ],
  then: {
    motion: "party",
    layouts: { main: "dashboard", stage: "arcade_wall", gone_zone: "gone_layout" },
    stage_mood: "wind_down",
    palette: { primary: "#112233", accent: "#445566" },
    sound: true,
    quiet: true,
    hero_off: ["photo", "bracket"],
  },
  hold_minutes: 20,
  blend_seconds: 45,
};

const view = (edit: Scene, layouts: readonly LayoutChoice[] | null = LAYOUTS) =>
  String(
    scenesPageView({
      scenes: [
        ...PRESETS.slice(0, 4),
        ...(PRESETS.includes(edit) ? [] : [edit]),
        PRESETS[4] as Scene,
      ],
      revision: 3,
      zones: ZONES,
      now: [],
      crew: null,
      days: [],
      chartZone: "main",
      edit,
      canWrite: true,
      canTake: true,
      timeZone: "UTC",
      zoneName,
      kinds: KINDS,
      layouts,
    }),
  );

async function open(edit: Scene, width = 1280, layouts?: readonly LayoutChoice[] | null) {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  const body = view(edit, layouts);
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head><meta charset="utf-8" /><style>${css}</style></head><body class="lanstage-page"><div class="lanstage-pagehead"><h1>Scenes</h1></div>${body}<script>${script}</script><script>${undo}</script></body></html>`,
    }),
  );
  await page.goto(`${ORIGIN}/moments/scenes?edit=${edit.key}`);
  return page;
}

/** What the save form sends, as the server's form parser gives it. */
async function sent(page: Page): Promise<Raw> {
  const entries = await page.$eval('form[action$="/scenes/save"]', (form) =>
    [...new FormData(form as HTMLFormElement)].map(
      ([k, v]) => [k, typeof v === "string" ? v : v.name] as const,
    ),
  );
  const raw: Raw = {};
  for (const [k, v] of entries) {
    const had = raw[k];
    raw[k] = had === undefined ? v : [...(Array.isArray(had) ? had : [had]), v];
  }
  return raw;
}

const layoutZones = (s: Scene) => [...new Set([...ZONES, ...Object.keys(s.then.layouts)])];

describe.skipIf(browser === undefined)("the Scenes editor in Chromium", { timeout: 30_000 }, () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("opens each built-in and a scene with every field set, sends it back unchanged and reads the same", async () => {
    // A colour field sends lowercase: a palette the API stored in capitals still comes back as is (#1717).
    const capitals: Scene = { ...FULL, key: "capitals", then: { ...FULL.then, palette: { primary: "#FF8800", accent: "#AaBbCc" } } }; // prettier-ignore
    for (const scene of [...PRESETS, FULL, capitals]) {
      const page = await open(scene);
      const again = sceneFromForm(await sent(page), scene, layoutZones(scene));
      expect(again, scene.key).toEqual(scene);
      expect(whenWords(again)).toBe(whenWords(scene));
      await page.context().close();
    }
  });

  it("keeps a stored layout when Screen does not answer", async () => {
    const page = await open(FULL, 1280, null);
    expect(sceneFromForm(await sent(page), FULL, layoutZones(FULL))).toEqual(FULL);
    await page.context().close();
  });

  it("types nothing: reasons, kinds, zones and layouts are picked", async () => {
    const page = await open(FULL);
    const typed = await page.$$eval(
      'form[action$="/scenes/save"] input:not([type="hidden"])',
      (inputs) =>
        inputs
          .map((i) => i as HTMLInputElement)
          .filter((i) => !["radio", "checkbox", "number", "time", "color"].includes(i.type))
          .map((i) => i.name),
    );
    expect(typed).toEqual(["name"]);
    expect(await page.$$("datalist")).toHaveLength(0);
    await page.context().close();
  });

  it("picks a layout by its picture and name, and says which is picked", async () => {
    const page = await open(PRESETS[3] as Scene);
    const face = page.locator(".moments-pick").first().locator("[data-pick-face]");
    expect(await face.textContent()).toContain("As the zone has it");
    await page.locator(".moments-pick").first().locator("summary").click();
    const options = page.locator(".moments-pick").first().locator(".moments-pick__opt");
    expect((await options.allTextContents()).map((t) => t.trim())).toEqual([
      "As the zone has it",
      "One big",
      "Six boxes",
      "One big, on its side",
      "Arcade wall",
    ]);
    expect(await options.nth(4).locator("svg rect").count()).toBe(2);
    await options.nth(4).click();
    expect(await face.textContent()).toContain("Arcade wall");
    expect(await page.locator(".moments-pick").first().getAttribute("open")).toBeNull();
    expect((await sent(page)).layout_main).toBe("arcade_wall");
    await page.context().close();
  });

  it("says what the event no longer has, and keeps it picked", async () => {
    const page = await open(FULL);
    const text = await page.locator(".moments-editor").textContent();
    expect(text).toContain("Cosplay (no longer a kind)");
    expect(text).toContain("gone layout (no longer in the theme)");
    expect(text).toContain("gone_zone (no longer a zone)");
    await page.context().close();
  });

  it("adds a kind from + Kind and takes one off with its ×, by name", async () => {
    const page = await open(PRESETS[2] as Scene);
    const reason = page.locator(".moments-reason").first();
    expect(await reason.locator(".moments-choice-chip").first().textContent()).toContain("Doors");
    await reason.locator(".moments-kinds__more summary").click();
    await reason.locator(".moments-choice-chip", { hasText: "Ceremony" }).click();
    await reason.locator(".moments-choice-chip", { hasText: "Doors" }).click();
    expect((await sent(page)).c0_kinds).toBe("ceremony");
    await page.context().close();
  });

  it("shows the zones only for Only some…", async () => {
    const page = await open(PRESETS[3] as Scene);
    const some = page.locator(".moments-zones__some");
    expect(await some.isVisible()).toBe(false);
    await page.locator(".moments-choice-chip", { hasText: "Only some…" }).click();
    expect(await some.isVisible()).toBe(true);
    await some.locator(".moments-choice-chip", { hasText: "Stage" }).click();
    const raw = await sent(page);
    expect(sceneFromForm(raw, PRESETS[3] as Scene, ZONES).zones).toEqual(["stage"]);
    await page.context().close();
  });

  it("sits beside the list on a PC, and is a page of its own with a way back on a phone", async () => {
    const pc = await open(PRESETS[3] as Scene, 1280);
    const list = await pc.locator(".moments-scenes-list").boundingBox();
    const editor = await pc.locator(".moments-editor").boundingBox();
    expect(list !== null && editor !== null && editor.x > list.x + list.width).toBe(true);
    expect(await pc.locator(".moments-scenes-back").isVisible()).toBe(false);
    expect(await pc.locator(".moments-scene-row--chosen").textContent()).toContain("Peak");
    await pc.context().close();
    const phone = await open(PRESETS[3] as Scene, 390);
    expect(await phone.locator(".moments-scenes-list").isVisible()).toBe(false);
    expect(await phone.locator(".moments-scenes-top").isVisible()).toBe(false);
    expect(await phone.locator(".lanstage-pagehead").isVisible()).toBe(false);
    expect(await phone.locator(".moments-scenes-back").getAttribute("href")).toBe(
      "/moments/scenes",
    );
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth);
    expect(wide).toBeLessThanOrEqual(390);
    await phone.context().close();
  });

  it("gives the list back while Delete's Undo shows, and the editor again on Undo", async () => {
    for (const width of [1280, 390]) {
      const page = await open(PRESETS[3] as Scene, width);
      await page.getByRole("button", { name: "Delete Peak" }).click();
      await page.locator(".lanstage-undo").waitFor();
      expect(await page.locator(".moments-editor").isVisible(), String(width)).toBe(false);
      expect(await page.locator(".moments-scenes-list").isVisible(), String(width)).toBe(true);
      expect(await page.locator(".moments-scenes-top").isVisible(), String(width)).toBe(true);
      expect(await page.locator(".lanstage-pagehead").isVisible(), String(width)).toBe(true);
      const split = await page.locator(".moments-scenes-split").boundingBox();
      const list = await page.locator(".moments-scenes-list").boundingBox();
      expect(list?.width, String(width)).toBe(split?.width);
      await page.locator(".lanstage-undo").getByRole("button", { name: "Undo" }).click();
      expect(await page.locator(".moments-editor").isVisible(), String(width)).toBe(true);
      expect(await page.locator(".moments-scenes-list").isVisible(), String(width)).toBe(
        width === 1280,
      );
      await page.context().close();
    }
  });
});
