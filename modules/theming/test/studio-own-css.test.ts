/**
 * The Advanced page without the CSS editor (#1592): a theme's own CSS read-only, with its export
 * and Remove it; and Publish held for an imported package's fit check, which the page names.
 */
import { describe, expect, it } from "vitest";
import { draftFiles } from "./drafting.js";
import { DATABASE_URL, get, send } from "./helpers.js";
import { demoZip, putPackage } from "./packaging.js";

describe.skipIf(!DATABASE_URL)("the Advanced page's own CSS and fit check", () => {
  const t = draftFiles();
  const page = (path: string, session = "admin") => get(t.h, path, { session });

  it("shows a theme's own CSS read-only, with its export and Remove it, and opens no CSS editor", async () => {
    const res = await putPackage(t.h, await demoZip("terminal"), { session: "embedder" });
    expect(res.statusCode).toBe(200);
    for (const path of [
      "/theming/studio/advanced",
      "/theming/studio/advanced?edit=css%2Ftheme.css",
    ]) {
      const body = (await page(path)).body;
      expect(body, path).not.toContain('data-action="editor"');
      expect(body, path).toContain('id="lanstage-studio-own-css"');
      expect(body, path).toMatch(
        /<pre class="lanstage-studio-own-css__text"[^>]*>[^<]*\.lanstage-/,
      );
      expect(body, path).toContain('href="/api/theming/draft/package"');
      expect(body, path).toContain('data-action="css-remove"');
      expect(body, path).toContain('href="#lanstage-studio-own-css"');
    }
  });

  it("shows no own CSS part for a theme without CSS", async () => {
    await t.fresh();
    expect((await page("/theming/studio/advanced")).body).not.toContain("lanstage-studio-own-css");
  });

  it("holds Publish of an imported draft for its fit check, and names what the check found", async () => {
    const res = await putPackage(t.h, await demoZip("default"));
    const draft = res.json<{ draft_version: number }>();
    const held = (await page("/theming/studio/advanced")).body;
    expect(held).toContain('data-fit-check="pending"');
    expect(held).toMatch(/<button[^>]*data-action="publish"[^>]*disabled/);
    await send(t.h, "PUT", "/api/theming/draft/fit", {
      draft_version: draft.draft_version,
      problems: [{ check: "cut", size: "1080 × 1920", box: "Now on", detail: "its text is cut" }],
    });
    const failed = (await page("/theming/studio/advanced")).body;
    expect(failed).toMatch(
      /class="lanstage-notice lanstage-notice--down [^"]*"[^>]*data-fit-check="failed"/,
    );
    expect(failed).toContain("Now on at 1080 × 1920");
    expect(failed).toMatch(/<button[^>]*data-action="publish"[^>]*disabled/);
    await send(t.h, "PUT", "/api/theming/draft/fit", {
      draft_version: draft.draft_version,
      problems: [],
    });
    const passed = (await page("/theming/studio/advanced")).body;
    expect(passed).not.toContain("data-fit-check");
    expect(passed).not.toMatch(/<button[^>]*data-action="publish"[^>]*disabled/);
  });
});
