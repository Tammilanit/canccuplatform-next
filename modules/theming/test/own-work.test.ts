/**
 * When Pick a look asks before a replace (plan issue-784 D11, `src/own-work.ts`): only for work of
 * the organiser's own that the replace would drop, so never for parts the draft no longer holds
 * or for a refused file's row, which holds no work (#1340).
 */
import { describe, expect, it } from "vitest";
import { draftFiles } from "./drafting.js";
import type { DraftBody } from "./drafting.js";
import { DATABASE_URL, get, send } from "./helpers.js";

describe.skipIf(!DATABASE_URL)("own work before a replace", () => {
  const t = draftFiles();

  const apply = (body: Record<string, unknown>) =>
    send(t.h, "PUT", "/api/theming/draft/preset", body, { session: "embedder" });
  const own = async () =>
    /data-own-work="1"/.test(
      (await get(t.h, "/theming/studio/yours", { session: "embedder" })).body,
    );

  it("is none once back to simple has taken a preset's CSS, fonts and templates away", async () => {
    const fresh = await t.fresh();
    const levelUp = await apply({
      preset: "level-up",
      scheme: "sunset",
      draft_version: fresh.draft_version,
    });
    expect(levelUp.statusCode).toBe(200);
    const css = await t.put(
      "css/extra.css",
      levelUp.json<DraftBody>().draft_version,
      Buffer.from(".t-extra { color: red; }"),
    );
    expect(await own()).toBe(true);
    const simple = await send(
      t.h,
      "POST",
      "/api/theming/draft/mode",
      { draft_version: css.json<DraftBody>().draft_version, mode: "simple", remove_advanced: true },
      { session: "embedder" },
    );
    expect(simple.statusCode).toBe(200);
    expect(await own()).toBe(false);
  });

  it("is none after applying a saved look that was saved with a refused file", async () => {
    const fresh = await t.fresh();
    // Work of the draft's own, which the saved look holds the same, beside the refused file.
    const css = await t.put(
      "css/own.css",
      fresh.draft_version,
      Buffer.from(".t-own { color: red; }"),
    );
    const refused = await t.put(
      "fonts/broken.woff2",
      css.json<DraftBody>().draft_version,
      Buffer.from("nope"),
    );
    expect(refused.statusCode).toBe(200);
    expect(refused.json<DraftBody>().problems).toContainEqual(
      expect.objectContaining({ severity: "error", path: "fonts/broken.woff2" }),
    );
    const saved = await send(t.h, "POST", "/api/theming/presets", { name: "With a refusal" });
    expect(saved.statusCode).toBe(201);
    const applied = await apply({
      preset: saved.json<{ id: string }>().id,
      draft_version: refused.json<DraftBody>().draft_version,
    });
    expect(applied.statusCode).toBe(200);
    expect(await own()).toBe(false);
  });
});
