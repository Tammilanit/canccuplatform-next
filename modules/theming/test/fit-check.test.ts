/**
 * The fit check of an imported package (#1592; contracts/theming.md, The theme package): a draft
 * a zip made is drawn by the Theme studio at the layout guard's sizes, which stores what its `cut`
 * and `clipped` checks found for that draft version; Publish takes the draft only once a check
 * found nothing, and a refusal names each box and its size.
 */
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { draftFiles } from "./drafting.js";
import type { DraftBody } from "./drafting.js";
import { DATABASE_URL, code, send } from "./helpers.js";
import { demoZip, putPackage } from "./packaging.js";
import { packageZip } from "./zips.js";

type Fit = { state: "pending" | "passed" | "failed"; problems: unknown[] } | null;
type Body = DraftBody & { fit_check: Fit };

const CUT = {
  check: "cut",
  size: "2560 × 1440",
  box: "Leaderboard",
  detail: "its text is 812×120 in a box of 790×120",
};

describe.skipIf(!DATABASE_URL)("the fit check of an imported package", () => {
  const d = draftFiles();
  const imported = async (): Promise<Body> => {
    const res = await putPackage(d.h, await demoZip("default"));
    expect(res.statusCode).toBe(200);
    return res.json<Body>();
  };
  const fit = (version: number, problems: unknown[]) =>
    send(d.h, "PUT", "/api/theming/draft/fit", { draft_version: version, problems });
  const publish = (version: number) =>
    send(d.h, "POST", "/api/theming/draft/publish", { draft_version: version });

  it("holds an imported draft from Publish until its version is checked", async () => {
    const draft = await imported();
    expect(draft.fit_check).toEqual({ state: "pending", problems: [] });
    const res = await publish(draft.draft_version);
    expect([res.statusCode, code(res)]).toEqual([409, "fit_check_needed"]);
  });

  it("refuses Publish while the check found cut text, naming the box and the size", async () => {
    const draft = await imported();
    const checked = await fit(draft.draft_version, [CUT]);
    expect(checked.statusCode).toBe(200);
    expect(checked.json<Body>()).toMatchObject({
      draft_version: draft.draft_version,
      fit_check: { state: "failed", problems: [CUT] },
    });
    const res = await publish(draft.draft_version);
    expect([res.statusCode, code(res)]).toEqual([409, "fit_check_failed"]);
    expect(res.json<{ error: { message: string } }>().error.message).toContain(
      "Leaderboard at 2560 × 1440",
    );
  });

  it("publishes once the check of this version found nothing", async () => {
    const draft = await imported();
    expect((await fit(draft.draft_version, [])).json<Body>().fit_check?.state).toBe("passed");
    expect((await publish(draft.draft_version)).statusCode).toBe(201);
  });

  it("keeps a clean check through later changes, and checks a failed one again after a change", async () => {
    const draft = await imported();
    await fit(draft.draft_version, [CUT]);
    const calm = (version: number) =>
      send(d.h, "PATCH", "/api/theming/draft/tokens", {
        draft_version: version,
        tokens: { motion: "calm" },
      });
    const changed = (await calm(draft.draft_version)).json<Body>();
    expect(changed.fit_check?.state).toBe("pending");
    expect(code(await publish(changed.draft_version))).toBe("fit_check_needed");
    await fit(changed.draft_version, []);
    const again = (await calm(changed.draft_version)).json<Body>();
    expect(again.fit_check?.state).toBe("passed");
    expect((await publish(again.draft_version)).statusCode).toBe(201);
  });

  it("stores a problem whose text was cut through an emoji", async () => {
    const draft = await imported();
    // The guard and the studio cut by UTF-16 units: half of 🎮 can be the last unit.
    const half = "🎮".slice(0, 1);
    const res = await fit(draft.draft_version, [
      { ...CUT, box: `Top games ${half}`, detail: `name: Demo ${half}` },
    ]);
    expect(res.statusCode).toBe(200);
    const stored = res.json<Body>().fit_check;
    expect(stored?.state).toBe("failed");
    expect(stored?.problems).toEqual([
      { ...CUT, box: "Top games \uFFFD", detail: "name: Demo \uFFFD" },
    ]);
  });

  it("answers an unchecked import with an error by its problems, not by the check", async () => {
    const res = await putPackage(
      d.h,
      packageZip({
        "theme.yaml": stringify({ schema_version: 1, name: "Broken", css: ["css/theme.css"] }),
        // An image the package does not hold: css_forbidden, an error.
        "css/theme.css": ".t-a { background: url(images/bg.png); }",
      }),
    );
    expect(res.statusCode).toBe(200);
    const draft = res.json<Body>();
    expect(draft.fit_check?.state).toBe("pending");
    const refused = await publish(draft.draft_version);
    expect([refused.statusCode, code(refused)]).toEqual([422, "theme_invalid"]);
    expect(refused.json<{ error: { problems: unknown[] } }>().error.problems).toContainEqual(
      expect.objectContaining({ severity: "error", code: "css_forbidden" }),
    );
  });

  it("refuses a check of another version", async () => {
    const draft = await imported();
    const res = await fit(draft.draft_version + 1, []);
    expect([res.statusCode, code(res)]).toEqual([409, "version_conflict"]);
  });

  it("asks nothing of a draft no zip made", async () => {
    const draft = (await d.fresh()) as Body;
    expect(draft.fit_check).toBeNull();
    const res = await fit(draft.draft_version, []);
    expect([res.statusCode, code(res)]).toEqual([409, "fit_check_not_needed"]);
    expect((await publish(draft.draft_version)).statusCode).toBe(201);
  });

  it("checks a saved preset with CSS of its own again, and asks nothing of a platform preset", async () => {
    const terminal = await putPackage(d.h, await demoZip("terminal"), { session: "embedder" });
    const version = terminal.json<Body>().draft_version;
    await fit(version, []);
    const saved = await send(d.h, "POST", "/api/theming/presets", { name: "Green" });
    const id = saved.json<{ id: string }>().id;
    const apply = (body: Record<string, unknown>) =>
      send(d.h, "PUT", "/api/theming/draft/preset", body, { session: "embedder" });
    const mine = await apply({ preset: id, draft_version: version });
    expect(mine.statusCode).toBe(200);
    expect(mine.json<Body>().fit_check?.state).toBe("pending");
    const platform = await apply({
      preset: "level-up",
      scheme: "sunset",
      draft_version: mine.json<Body>().draft_version,
    });
    expect(platform.statusCode).toBe(200);
    expect(platform.json<Body>().fit_check).toBeNull();
  });

  it("refuses a problem that is not a cut or a clipped glow", async () => {
    const draft = await imported();
    for (const problems of [[{ ...CUT, check: "scale" }], [{ ...CUT, size: "" }], "none"]) {
      const res = await fit(draft.draft_version, problems as unknown[]);
      expect([res.statusCode, code(res)]).toEqual([400, "invalid_request"]);
    }
  });
});
