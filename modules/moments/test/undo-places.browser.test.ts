/// <reference lib="dom" />
/**
 * What waits 10 s with Undo in Moments (#1603), in Chromium with the shell's undo.js on the
 * server's own markup: a scheduled announcement's withdraw, a story's Remove step and Remove this
 * trigger, and a storyboard's Reset to default. For each: sent when the time is up, nothing sent
 * on Undo, and a refusal when another person changed it first. The page server below answers as
 * the pages do (story/pages.ts back(): a 303 to the page with `done` or `error`) and applies a
 * story's form with storyFromForm, so the removals it receives are the ones the story loses.
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { listView } from "../src/announce/list-views.js";
import { builderView } from "../src/story/builder.js";
import { describeStory } from "../src/story/describe.js";
import { storyFromForm } from "../src/story/form.js";
import type { Story } from "../src/story/model.js";
import { pickerView } from "../src/story/picker-view.js";
import { PRESETS } from "../src/story/presets.js";
import { DEFAULT_SETTINGS } from "../src/story/store.js";
import { DEFAULT_TIMING } from "../src/story/timing.js";
import { launch } from "./chromium.js";

const browser = await launch();
const undo = readFileSync(createRequire(import.meta.url).resolve("@lanstage/ui/undo.js"), "utf8");
const NOW = Date.parse("2026-03-14T18:00:00Z");
const EVENT = {
  name: "Demo Event",
  hostname: null,
  time_zone: "UTC",
  starts_at: "2026-03-14T12:00:00Z",
  ends_at: "2026-03-15T18:00:00Z",
};
// A preset with two steps or more and a trigger, copied into the event.
const STORY = {
  ...(PRESETS.find((p) => p.round.steps.length > 1 && p.triggers.length > 0) as Story),
};
const COPIES = PRESETS.slice(0, 2).map((p) => ({ ...p, preset: p.key }));

interface World {
  /** Seconds before each scheduled announcement goes out, as the list is drawn. */
  due: Record<string, number>;
  revision: number;
  story: Story;
  withdrawn: string[];
  resets: string[];
  posts: number;
}

function view(world: World, url: URL) {
  if (url.pathname === "/moments/announce")
    return listView({
      listed: ["an_1", "an_2"]
        .filter((id) => !world.withdrawn.includes(id))
        .map((id) => ({
          id,
          status: "scheduled",
          title: `Doors ${id}`,
          level: "info",
          when: "at 20:15",
          dueIn: world.due[id] ?? 3600,
        })),
      canWrite: true,
      templates: [],
      canDeleteTemplates: false,
    });
  if (url.searchParams.has("edit"))
    return builderView({
      story: world.story,
      d: describeStory(world.story, DEFAULT_SETTINGS, () => 0),
      settings: DEFAULT_SETTINGS,
      zoneName: (z) => z,
      zones: ["main"],
      cues: [],
      revision: world.revision,
      canWrite: true,
      canTake: false,
      step: 1,
      sample: (text) => text,
    });
  return pickerView({
    stories: COPIES,
    runs: [],
    items: [],
    now: NOW,
    ctx: { items: [], now: NOW, event: EVENT },
    settings: DEFAULT_TIMING,
    canWrite: true,
    canTake: false,
    revision: world.revision,
  });
}

/** The change a POST asks for, or the refusal the page would draw. */
function apply(world: World, path: string, f: Record<string, string | string[]>): string | null {
  const id = /^\/moments\/announce\/(\w+)\/withdraw$/.exec(path)?.[1];
  if (id !== undefined) {
    if (world.withdrawn.includes(id)) return "It is no longer scheduled.";
    world.withdrawn.push(id);
    return null;
  }
  if (Number(f.revision) !== world.revision) return "It was changed meanwhile.";
  world.revision += 1;
  if (path.endsWith("/save")) world.story = storyFromForm(f, world.story);
  else world.resets.push(path);
  return null;
}

const servers: { close(): unknown }[] = [];

async function open(path: string, due: World["due"] = {}): Promise<{ page: Page; world: World }> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const world: World = { due, revision: 3, story: STORY, withdrawn: [], resets: [], posts: 0 };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://moments.test");
      if (req.method === "GET") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return void res.end(
          `<!doctype html><html><body><main><h1>Moments</h1>${String(view(world, url))}</main><script>${undo}</script></body></html>`,
        );
      }
      world.posts += 1;
      const f: Record<string, string | string[]> = {};
      for (const [k, v] of new URLSearchParams(body))
        f[k] = k in f ? [f[k] ?? []].flat().concat(v) : v;
      const refused = apply(world, url.pathname, f);
      const back = url.pathname.endsWith("/save")
        ? "/moments/storyboards?edit=x&"
        : url.pathname.includes("announce")
          ? "/moments/announce?"
          : "/moments/storyboards?";
      res.writeHead(303, {
        location: `${back}${refused === null ? "done=Saved." : `error=${encodeURIComponent(refused)}`}`,
      });
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.clock.install();
  await page.goto(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}${path}`);
  return { page, world };
}

const BUILDER = "/moments/storyboards?edit=x";
const removeStep = (page: Page) => page.getByRole("button", { name: "Remove step" }).click();
async function removeTrigger(page: Page) {
  await page.locator("#trigger-0 > summary").click();
  await page.locator("#trigger-0").getByRole("button", { name: "Remove this trigger" }).click();
}
async function reset(page: Page, n: number) {
  const more = page.locator(`summary[aria-label="More for ${COPIES[n]?.name ?? ""}"]`);
  await more.click();
  await page
    .locator("details", { has: more })
    .getByRole("button", { name: "Reset to default" })
    .click();
}
const steps = (w: World) => w.story.round.steps.length;
const undoButton = (page: Page) => page.locator(".lanstage-undo__button").click();

describe.skipIf(browser === undefined)("Moments' removals wait 10 s with Undo (#1603)", () => {
  afterAll(async () => {
    for (const s of servers) s.close();
    await browser?.close();
  });

  describe("a scheduled announcement's withdraw", () => {
    it("is sent when the time is up, and not before", async () => {
      const { page, world } = await open("/moments/announce");
      await page.getByRole("button", { name: "Withdraw" }).first().click();
      expect(await page.locator("#announcement-an_1").isHidden()).toBe(true);
      await page.clock.runFor(9000);
      expect(world.posts).toBe(0);
      await page.clock.runFor(1500);
      await page.waitForURL(/done=Saved/);
      expect(world.withdrawn).toEqual(["an_1"]);
    });

    it("sends nothing on Undo", async () => {
      const { page, world } = await open("/moments/announce");
      await page.getByRole("button", { name: "Withdraw" }).first().click();
      await undoButton(page);
      expect(await page.locator("#announcement-an_1").isVisible()).toBe(true);
      await page.clock.runFor(30000);
      expect(world.posts).toBe(0);
    });

    it("goes at once when it is due within the wait, so it never goes out (#1650)", async () => {
      const { page, world } = await open("/moments/announce", { an_1: 8 });
      await page.getByRole("button", { name: "Withdraw" }).first().click();
      await page.waitForURL(/done=Saved/);
      expect(world.withdrawn).toEqual(["an_1"]);
    });

    it("held on its Undo, it still goes before it is due (#1650)", async () => {
      const { page, world } = await open("/moments/announce", { an_1: 30 });
      await page.getByRole("button", { name: "Withdraw" }).first().click();
      await page.locator(".lanstage-undo__button").focus();
      await page.clock.runFor(25000);
      expect(world.posts).toBe(0);
      await page.clock.runFor(2500);
      await page.waitForURL(/done=Saved/);
      expect(world.withdrawn).toEqual(["an_1"]);
    });

    it("lands on the refusal when another person withdrew it first", async () => {
      const { page, world } = await open("/moments/announce");
      await page.getByRole("button", { name: "Withdraw" }).first().click();
      world.withdrawn.push("an_1");
      await page.clock.runFor(10500);
      await page.waitForURL(/error=It%20is%20no%20longer%20scheduled/);
    });
  });

  describe("a story's Remove step and Remove this trigger", () => {
    it("Remove step is sent when the time is up, and the story loses that step", async () => {
      const { page, world } = await open(BUILDER);
      await removeStep(page);
      await page.clock.runFor(9000);
      expect(world.posts).toBe(0);
      await page.clock.runFor(1500);
      await page.waitForURL(/done=Saved/);
      const kinds = (list: Story["round"]["steps"]) => list.map((x) => x.template);
      expect(kinds(world.story.round.steps)).toEqual(
        kinds(STORY.round.steps.filter((_, i) => i !== 1)),
      );
    });

    it("sends nothing on Undo of either", async () => {
      const { page, world } = await open(BUILDER);
      await removeStep(page);
      await undoButton(page);
      await removeTrigger(page);
      expect(await page.locator("#trigger-0").isHidden()).toBe(true);
      await undoButton(page);
      expect(await page.locator("#trigger-0").isVisible()).toBe(true);
      await page.clock.runFor(30000);
      expect(world.posts).toBe(0);
    });

    it("Remove step, Remove this trigger and Save go as one request at the form's revision", async () => {
      const { page, world } = await open(BUILDER);
      await removeStep(page);
      await removeTrigger(page);
      await page.getByRole("button", { name: "Save", exact: true }).first().click();
      await page.waitForURL(/done=Saved/);
      expect(world.posts).toBe(1);
      expect(steps(world)).toBe(STORY.round.steps.length - 1);
      expect(world.story.triggers).toHaveLength(STORY.triggers.length - 1);
    });

    it("lands on the refusal when another person changed the story first", async () => {
      const { page, world } = await open(BUILDER);
      await removeStep(page);
      world.revision += 1;
      await page.clock.runFor(10500);
      await page.waitForURL(/error=It%20was%20changed%20meanwhile/);
      expect(steps(world)).toBe(STORY.round.steps.length);
    });
  });

  describe("a storyboard's Reset to default", () => {
    it("two resets both go, the second at the revision the first left", async () => {
      const { page, world } = await open("/moments/storyboards");
      await reset(page, 0);
      await reset(page, 1);
      await page.clock.runFor(10500);
      await page.waitForURL(/done=Saved/);
      expect(world.resets).toEqual(COPIES.map((c) => `/moments/storyboards/${c.key}/reset`));
      expect(world.revision).toBe(5);
    });

    it("sends nothing on Undo", async () => {
      const { page, world } = await open("/moments/storyboards");
      await reset(page, 0);
      await undoButton(page);
      await page.clock.runFor(30000);
      expect(world.posts).toBe(0);
    });

    it("says the refusal when another person changed the storyboards first", async () => {
      const { page, world } = await open("/moments/storyboards");
      await reset(page, 0);
      world.revision += 1;
      await reset(page, 1);
      await expect
        .poll(() =>
          page
            .locator(".lanstage-undo")
            .getByText("Couldn't do that: It was changed meanwhile.")
            .count(),
        )
        .toBe(1);
      expect(world.resets).toEqual([]);
    });
  });
});
