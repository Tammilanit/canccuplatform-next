/// <reference lib="dom" />
/**
 * More of Moments' taps that took effect at once, now held 10 s with Undo (#1671), in Chromium
 * with the shell's undo.js on the server's own markup: a scene's Delete and the scenes' Reset to
 * default, the priorities' Reset to default and a zone's Follow the event order, an announcement
 * template's Delete, and a cue's Reset to default and Remove this cue. For each: nothing goes
 * before the time is up, it goes once it is, and nothing goes on Undo. Removing an uploaded sound
 * deletes its file, so it asks on the page first: kept, nothing goes; done, it goes.
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import type { Html } from "@lanstage/ui";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { DEFAULT_AIR } from "../src/air-settings.js";
import { listView } from "../src/announce/list-views.js";
import type { Template } from "../src/announce/templates.js";
import { DEFAULT_ORDER } from "../src/arbiter.js";
import { BUILTIN_CUES, DEFAULT_SOUND_SETTINGS } from "../src/cues/catalog.js";
import { cueEditor } from "../src/cues/cue-form.js";
import { libraryView } from "../src/cues/library-view.js";
import { scenesPageView } from "../src/scene-views.js";
import { PRESETS } from "../src/scenes.js";
import { prioritiesView } from "../src/settings-views.js";
import { DEFAULT_TIMES } from "../src/times.js";
import { launch } from "./chromium.js";

const browser = await launch();
const undo = readFileSync(createRequire(import.meta.url).resolve("@lanstage/ui/undo.js"), "utf8");

const SCENE = PRESETS[0];
const TEMPLATE: Template = {
  key: "doors_open",
  name: "Doors <open>",
  title: "Doors open",
  body: "",
  level: "info",
  icon: "info",
  builtin: false,
  variables: [],
  revision: 1,
};
// A pack cue changed here (Reset to default), and one of the event's own (Remove this cue).
const PACK_CUE = BUILTIN_CUES.find((c) => c.name === "tournament.start");
if (SCENE === undefined || PACK_CUE === undefined) throw new Error("fixtures changed");
const CHANGED = { ...PACK_CUE, level: PACK_CUE.level === 50 ? 60 : 50, revision: 2 };
const OWN = { ...PACK_CUE, name: "story.quiz.1", builtin: false, revision: 1 };
const SOUND = {
  id: "up_1",
  title: "Our <horn>",
  url: "/moments/sounds/up_1",
  length_ms: 1500,
  source: "upload" as const,
  used_by: [],
  warning: null,
};

const priorities = (scope: string) =>
  prioritiesView({
    scope,
    order: DEFAULT_ORDER,
    draft: false,
    zones: ["main"],
    zoneName: () => "Main hall",
    own: ["main"],
    revision: 4,
    air: DEFAULT_AIR,
    times: DEFAULT_TIMES,
    preview: null,
    rules: [],
    cues: [],
    canWrite: true,
  });
const cue = (c: typeof CHANGED) =>
  cueEditor({
    cue: c,
    library: [],
    settings: DEFAULT_SOUND_SETTINGS,
    zones: [{ key: "main", name: "Main hall" }],
    canTake: false,
  });

const PAGES: Record<string, () => Html> = {
  "/moments/scenes": () =>
    scenesPageView({
      scenes: PRESETS,
      revision: 7,
      zones: ["main"],
      now: [],
      crew: null,
      days: [],
      chartZone: "main",
      // The scene's Delete is in its editor (#1705).
      edit: SCENE ?? null,
      canWrite: true,
      canTake: false,
      timeZone: "UTC",
      zoneName: (z) => z,
    }),
  "/moments/priorities": () => priorities(""),
  "/moments/priorities/main": () => priorities("main"),
  "/moments/announce": () =>
    listView({ listed: [], canWrite: true, templates: [TEMPLATE], canDeleteTemplates: true }),
  "/moments/cues/edit/pack": () => cue(CHANGED),
  "/moments/cues/edit/own": () => cue(OWN),
  "/moments/cues/library": () => libraryView({ library: [SOUND], canWrite: true }),
};

const servers: { close(): unknown }[] = [];

/**
 * The page at `path`; every POST is kept in `posts` (its path, and its `do` when it has one: the
 * priorities' Reset and Follow share a path) and sent back to the page.
 */
async function open(path: string): Promise<{ page: Page; posts: string[] }> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const posts: string[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://moments.test");
      if (req.method === "POST") {
        const action = new URLSearchParams(Buffer.concat(chunks).toString()).get("do");
        posts.push(action === null ? url.pathname : `${url.pathname} do=${action}`);
        res.writeHead(303, { location: `${path}?done=Saved.` });
        return void res.end();
      }
      const view = PAGES[url.pathname];
      res.writeHead(view ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><html><body><main><h1>Moments</h1>${view ? String(view()) : ""}</main><script>${undo}</script></body></html>`,
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.clock.install();
  await page.goto(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}${path}`);
  return { page, posts };
}

interface Place {
  name: string;
  path: string;
  tap: (page: Page) => Promise<void>;
  sends: string;
  /** What the page hides while it waits. */
  hides?: string;
  /** Where the page goes once it went: back where the server sends it, or on. */
  lands?: RegExp;
}

const PLACES: Place[] = [
  {
    name: "a scene's Delete",
    path: "/moments/scenes",
    tap: (p) => p.getByRole("button", { name: `Delete ${SCENE.name}` }).click(),
    sends: "/moments/scenes/delete",
    hides: `#scene-${SCENE.key}`,
  },
  {
    name: "the scenes' Reset to default",
    path: "/moments/scenes",
    tap: (p) => p.getByRole("button", { name: "Reset to default" }).click(),
    sends: "/moments/scenes/reset",
  },
  {
    name: "the priorities' Reset to default",
    path: "/moments/priorities",
    tap: (p) => p.getByRole("button", { name: "Reset to default" }).click(),
    sends: "/moments/priorities do=reset",
  },
  {
    name: "a zone's Follow the event order",
    path: "/moments/priorities/main",
    tap: (p) => p.getByRole("button", { name: "Follow the event order" }).click(),
    sends: "/moments/priorities do=follow",
  },
  {
    name: "an announcement template's Delete",
    path: "/moments/announce",
    tap: (p) =>
      p.locator(`#template-${TEMPLATE.key}`).getByRole("button", { name: "Delete" }).click(),
    sends: `/moments/announce/templates/${TEMPLATE.key}/delete`,
    hides: `#template-${TEMPLATE.key}`,
  },
  {
    name: "a cue's Reset to default",
    path: "/moments/cues/edit/pack",
    tap: (p) => p.getByRole("button", { name: "Reset to default" }).click(),
    sends: `/moments/cues/edit/${CHANGED.name}/delete`,
  },
  {
    name: "Remove this cue",
    path: "/moments/cues/edit/own",
    tap: (p) => p.getByRole("button", { name: "Remove this cue" }).click(),
    sends: `/moments/cues/edit/${OWN.name}/delete`,
    hides: "main",
    lands: /\/moments\/cues$/,
  },
];

describe.skipIf(browser === undefined)("more of Moments' taps wait 10 s with Undo (#1671)", () => {
  afterAll(async () => {
    for (const s of servers) s.close();
    await browser?.close();
  });

  describe.each(PLACES)("$name", ({ path, tap, sends, hides, lands = /done=Saved/ }) => {
    it("goes when the time is up, and not before", async () => {
      const { page, posts } = await open(path);
      await tap(page);
      if (hides !== undefined) expect(await page.locator(hides).isHidden()).toBe(true);
      await page.clock.runFor(9000);
      expect(posts).toEqual([]);
      await page.clock.runFor(1500);
      await page.waitForURL(lands);
      expect(posts).toEqual([sends]);
      await page.close();
    });

    it("sends nothing on Undo", async () => {
      const { page, posts } = await open(path);
      await tap(page);
      await page.locator(".lanstage-undo__button").click();
      if (hides !== undefined) expect(await page.locator(hides).isVisible()).toBe(true);
      await page.clock.runFor(30000);
      expect(posts).toEqual([]);
      await page.close();
    });
  });

  describe("removing an uploaded sound asks first, as its file goes", () => {
    const remove = async (page: Page) => {
      await page.locator(`summary[aria-label="More for ${SOUND.title}"]`).click();
      await page.getByRole("button", { name: "Remove" }).click();
    };

    it("sends nothing when it is kept", async () => {
      const { page, posts } = await open("/moments/cues/library");
      await remove(page);
      await page.getByRole("button", { name: "Keep it" }).click();
      await page.clock.runFor(30000);
      expect(posts).toEqual([]);
      await page.close();
    });

    it("removes it once asked", async () => {
      const { page, posts } = await open("/moments/cues/library");
      await remove(page);
      await page.getByRole("button", { name: "Remove the sound" }).click();
      await page.waitForURL(/done=Saved/);
      expect(posts).toEqual([`/moments/cues/library/${SOUND.id}/remove`]);
      await page.close();
    });
  });
});
