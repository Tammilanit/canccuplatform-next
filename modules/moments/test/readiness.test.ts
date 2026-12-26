/**
 * Admin's readiness read (contracts/moments.md, Readiness, for admin; #1602): no story that is on
 * points to something removed: a run-of-show item, a scene or a place.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { ServiceIdentity } from "@lanstage/kit";
import { storeAgenda } from "../src/scene-store.js";
import { addZone } from "../src/store.js";
import { DEFAULT_SETTINGS, writeStories } from "../src/story/store.js";
import type { Story } from "../src/story/model.js";
import { DATABASE_URL, freshDatabase } from "./helpers.js";
import { SERVICE_KEY, appWorld } from "./app.js";
import type { AppWorld } from "./app.js";
import { TABLES, story } from "./story-kit.js";

describe.skipIf(!DATABASE_URL)("Moments' readiness for admin", () => {
  let pool: pg.Pool;
  let w: AppWorld;
  beforeAll(async () => {
    pool = await freshDatabase();
    w = await appWorld(pool);
  });
  afterAll(async () => {
    await w.app.close();
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query(`TRUNCATE ${TABLES}, moments_scenes`);
  });

  const read = (tenant = "demo", module = "admin") =>
    w.app.inject({
      method: "GET",
      url: `/internal/moments/readiness?tenant_id=${tenant}`,
      headers: new ServiceIdentity({ module, key: SERVICE_KEY }).headers("moments"),
    });
  const stories = (list: Story[]) =>
    w.tx("demo", (c) => writeStories(c, list, { ...DEFAULT_SETTINGS }, 1));
  const agenda = (ids: string[]) =>
    w.tx("demo", (c) =>
      storeAgenda(c, { agenda_version: 1, items: ids.map((id) => ({ id }) as never) }),
    );
  const onItem = (key: string, name: string, item: string): Story =>
    story({ key, name, triggers: [{ kind: "item", kinds: [], item_id: item, anchor: "start" }] });
  const check = async () => {
    const res = await read();
    expect(res.statusCode).toBe(200);
    return res.json<{ checks: Record<string, unknown>[] }>().checks[0];
  };

  it("is ready with the presets as they are", async () => {
    expect((await read()).json()).toEqual({
      checks: [
        {
          id: "moments.stories",
          name: "stories",
          severity: "minor",
          ready: true,
          text: "No story points to something removed",
          why: "",
          read_right: "moments.read",
          fix: { href: "/moments/storyboards", label: "Fix the stories", right: "moments.settings.write" }, // prettier-ignore
        },
      ],
    });
  });

  it("names a story on a removed run-of-show item, and leaves one that is off alone", async () => {
    await agenda(["a_quiz"]);
    await stories([
      onItem("quiz", "Quiz night", "a_quiz"),
      onItem("raffle", "Raffle", "a_gone"),
      { ...onItem("old", "Old one", "a_gone"), enabled: false },
    ]);
    expect(await check()).toMatchObject({
      ready: false,
      text: "Raffle points to something removed",
      why: "Its run-of-show item was removed, so it never plays.",
    });
  });

  it("an item is not judged before Moments has read the run of show", async () => {
    await stories([onItem("raffle", "Raffle", "a_gone")]);
    expect(await check()).toMatchObject({ ready: true });
  });

  it("counts stories on a removed scene or place", async () => {
    await w.tx("demo", (c) => addZone(c, "main"));
    await stories([
      story({ key: "a", name: "Lobby loop", conditions: { ...story().conditions, zones: ["lobby"] } }), // prettier-ignore
      story({ key: "b", name: "Night mood", triggers: [{ kind: "scene", scene_key: "gone_scene", change: "enters" }] }), // prettier-ignore
      story({ key: "c", name: "Main loop", conditions: { ...story().conditions, zones: ["main"] } }), // prettier-ignore
    ]);
    expect(await check()).toMatchObject({
      ready: false,
      text: "Two stories point to something removed",
      why: "Lobby loop and Night mood.",
    });
  });

  it("names the scene or the place for one story", async () => {
    await w.tx("demo", (c) => addZone(c, "main"));
    await stories([story({ key: "a", name: "Lobby loop", conditions: { ...story().conditions, zones: ["lobby"] } })]); // prettier-ignore
    expect(await check()).toMatchObject({ why: "Its place lobby was removed, so it never plays there." }); // prettier-ignore
    await stories([story({ key: "b", name: "Calm", conditions: { ...story().conditions, not_scenes: ["gone_scene"] } })]); // prettier-ignore
    expect(await check()).toMatchObject({ why: "Its scene gone_scene was removed." });
  });

  it("answers admin alone, and only for an event it knows", async () => {
    expect((await read("demo", "screen")).statusCode).toBe(403);
    expect((await read("nowhere")).statusCode).toBe(404);
  });
});
