/** The Studio pages under `/theming/studio/` (plan issue-185 D8, D10): brand kit, advanced, history. */
import { ADVANCED_CONTROLS } from "../src/studio-controls.js";
import { describe, expect, it } from "vitest";
import { withTenant } from "@lanstage/kit";
import { pageProblems } from "@lanstage/ui";
import { draftFiles, png } from "./drafting.js";
import type { DraftBody } from "./drafting.js";
import { DATABASE_URL, OUTSIDE_IP, get, send } from "./helpers.js";
import { demoZip, putPackage } from "./packaging.js";

describe.skipIf(!DATABASE_URL)("the Studio pages", () => {
  const t = draftFiles();
  /** A page as `session` sees it; "" sends no session cookie. */
  const page = (path: string, session = "admin") => get(t.h, path, { session });

  const publish = async (version: number) => {
    const res = await send(t.h, "POST", "/api/theming/draft/publish", { draft_version: version });
    expect(res.statusCode).toBe(201);
  };

  describe("access", () => {
    it("sends a browser without a session to admin's sign-in, back to the page", async () => {
      const res = await page("/theming/studio/history?before=3", "");
      expect(res.statusCode).toBe(303);
      expect(res.headers.location).toBe(
        `/admin/sign-in?next=${encodeURIComponent("/theming/studio/history?before=3")}`,
      );
    });

    it("asks for the session before the address rule, as admin's own pages do", async () => {
      const res = await get(t.h, "/theming/studio/", { host: "zeta.test", ip: OUTSIDE_IP });
      expect(res.statusCode).toBe(303);
      expect(res.headers.location).toBe(
        `/admin/sign-in?next=${encodeURIComponent("/theming/studio/")}`,
      );
    });

    it("sends someone without any role to admin's No role yet, not No access", async () => {
      const res = await page("/theming/studio/", "member");
      expect(res.statusCode).toBe(303);
      expect(res.headers.location).toBe("/admin/sign-in");
    });

    it("answers a page saying why to a session without theming.theme.write", async () => {
      const res = await page("/theming/studio/", "reader");
      expect(res.statusCode).toBe(403);
      expect(res.headers["content-type"]).toMatch(/^text\/html/);
      expect(res.body).toContain("No access");
      expect(res.body).toContain("the Theme studio");
      // The right's id goes to the log, never to the page (UX audit B3).
      expect(res.body).not.toContain("theming.theme.write");
    });

    it("keeps the admin address rule", async () => {
      const res = await get(t.h, "/theming/studio/", {
        host: "zeta.test",
        session: "admin",
        ip: OUTSIDE_IP,
      });
      expect(res.statusCode).toBe(403);
      expect(res.headers["content-type"]).toMatch(/^text\/html/);
    });

    it("sends the admin page policy: never framed, frames its own previews", async () => {
      await t.fresh();
      for (const path of [
        "/theming/studio/",
        "/theming/studio/advanced",
        "/theming/studio/history",
      ]) {
        const res = await page(path);
        expect(res.statusCode, path).toBe(200);
        const csp = res.headers["content-security-policy"] as string;
        expect(csp).toContain("frame-ancestors 'none'");
        expect(csp).toContain("frame-src 'self' https://alpha.test/theming/sandbox/");
        expect(csp).toMatch(/style-src 'self' 'nonce-[A-Za-z0-9+/=]+'/);
        expect(res.headers["cache-control"]).toBe("no-store");
        expect(res.headers["x-content-type-options"]).toBe("nosniff");
        expect(res.body).toContain('<script src="/theming/studio/static/studio.js"');
        expect(res.body).toContain('<script src="/theming/studio/static/studio-screen.js"');
      }
      const script = await page("/theming/studio/static/studio-screen.js");
      expect(script.statusCode).toBe(200);
      expect(script.headers["content-type"]).toMatch(/^text\/javascript/);
    });
  });

  describe("Make it yours (the brand kit grown)", () => {
    it("shows the current theme while there is no draft", async () => {
      const res = await page("/theming/studio/");
      expect(res.body).toContain('data-action="start"');
      expect(res.body).not.toContain('data-action="brand"');
      expect(res.body).toContain('data-fallback-src="/theming/studio/preview/screen"');
      expect(res.body).toContain('src="/theming/studio/preview/hub"');
      expect(res.body).not.toContain("theming.embeds.write");
    });

    it("shows the draft's brand, its colours and what was adjusted", async () => {
      const draft = await t.fresh();
      const res = await send(t.h, "PUT", "/api/theming/draft/brand", {
        draft_version: draft.draft_version,
        primary: "#1e1b4b",
        accent: "#f59e0b",
        scheme: "light",
        embed_color: "#11223344",
      });
      expect(res.statusCode).toBe(200);
      const body = (await page("/theming/studio/yours")).body;
      expect(body).toContain('data-draft-version="2"');
      // The field takes every colour the schema does, so its value never blocks a Save.
      const pattern = /name="embed_color" pattern="([^"]+)"[^>]*value="#11223344"/.exec(body)?.[1];
      expect(pattern).toBeDefined();
      expect(new RegExp(`^(?:${pattern})$`, "v").test("#11223344")).toBe(true);
      expect(new RegExp(`^(?:${pattern})$`, "v").test("#112233")).toBe(true);
      expect(body).toContain('data-action="brand"');
      expect(body).toContain('value="#1e1b4b"');
      expect(body).toMatch(/<input[^>]*value="light"[^>]*checked/);
      expect(body).toContain('data-token="primary_text"');
      // Each colour shows its colour and its hex; the made colours go by name, not token id.
      expect(body).toMatch(
        /<input[^>]*type="color"[^>]*data-hex-for="primary"[^>]*value="#1e1b4b"/,
      );
      expect(body).toContain("Text on primary");
      expect(body).not.toMatch(/<code>[a-z_]+<\/code>/);
      // The light scheme keeps the dark primary; the accent fails 3:1 on white and is shaded.
      expect(body).toContain('data-adjusted="accent"');
      expect(body).not.toContain('data-adjusted="primary"');
    });

    it("frames the draft preview of the current version: the screen, the phone and a hub page", async () => {
      const draft = await t.fresh();
      const v = draft.draft_version;
      const body = (await page("/theming/studio/yours")).body;
      const hubs = body.match(
        /src="\/theming\/studio\/preview\/hub\?lanstage_theme=draft&amp;v=\d+"/g,
      );
      expect(hubs).toEqual([
        `src="/theming/studio/preview/hub?lanstage_theme=draft&amp;v=${v}"`,
        `src="/theming/studio/preview/hub?lanstage_theme=draft&amp;v=${v}"`,
      ]);
      // The screen is the real player of a zone, given the draft's look; the sample is its fallback.
      expect(body).toContain(
        `data-fallback-src="/theming/studio/preview/screen?lanstage_theme=draft&amp;v=${v}"`,
      );
      expect(body).toContain(`data-tokens-css-url="/theming/studio/draft/tokens.css?v=${v}"`);
    });

    it("puts the controls beside the previews, Publish in the title row, Discard under the controls", async () => {
      await t.fresh();
      const body = (await page("/theming/studio/yours")).body;
      expect(body).toMatch(
        /class="lanstage-studio-depth"[\s\S]*data-action="brand"[\s\S]*data-screen-preview/,
      );
      const row = /data-refresh="actions"[^>]*>([\s\S]*?)<\/form>/.exec(body)?.[1] ?? "";
      expect(row).toContain("Saved");
      expect(body).toMatch(
        /data-refresh="actions"[\s\S]*Export[\s\S]*Import[\s\S]*data-action="publish"/,
      );
      expect(row).not.toContain("discard");
      // Sheet 6: Discard under the controls, apart from Publish; on a phone Preview and Publish
      // share a row above the bottom bar.
      expect(body).toMatch(
        /data-action="brand"[\s\S]*lanstage-studio-danger-link[^>]*data-action="discard-ask"/,
      );
      expect(body).toMatch(
        /class="lanstage-studio-pendbar"[^>]*>\s*<button[^>]*data-action="preview"[\s\S]*data-action="publish"/,
      );
      // Discard asks first, in a dialog of the page's own.
      expect(body).toMatch(/<dialog[^>]*lanstage-studio-dialog[\s\S]*data-action="discard"/);
    });

    it("offers the platform font while the draft has no pair, and no text font without fonts", async () => {
      await t.fresh();
      const body = (await page("/theming/studio/yours")).body;
      expect(body).toMatch(/name="font_pair" value="" checked/);
      expect(body).not.toContain('name="body"');
    });

    it("says what the page is for in its description, and where the draft stands in the body", async () => {
      await t.fresh();
      const body = (await page("/theming/studio/yours")).body;
      const desc = /<p class="lanstage-pagehead__desc">([\s\S]*?)<\/p>/.exec(body)?.[1];
      expect(desc).toBe(
        "Make the chosen look the event&#39;s own: its logo, colours, fonts and corners.",
      );
      const where = /<p class="lanstage-studio-status">([\s\S]*?)<\/p>/.exec(body)?.[1] ?? "";
      expect(where).toContain("last changed by you");
      expect(where).toContain("Nothing published yet");
      for (const jargon of ["advanced mode", "Revision 0", "u_admin", "Draft version"]) {
        expect(body).not.toContain(jargon);
      }
    });

    it("says a clean draft is ready to publish", async () => {
      await t.fresh();
      const body = (await page("/theming/studio/yours")).body;
      expect(body).toContain("Ready to publish");
      expect(body).toMatch(/<button[^>]*data-action="publish"(?![^>]*disabled)[^>]*>/);
    });

    it("runs publish's check, in words, with the fix as a button (UX audit C1)", async () => {
      const fonted = { host: "fonted.test", session: "admin" };
      const res = await send(t.h, "POST", "/api/theming/draft", { from: "current" }, fonted);
      expect(res.statusCode).toBe(201);
      const body = (await get(t.h, "/theming/studio/yours", fonted)).body;
      expect(body).toContain("Can&#39;t publish yet");
      expect(body).toContain("The text font Inter isn&#39;t in the theme");
      expect(body).toMatch(/data-action="font-system"[^>]*data-token="body"/);
      expect(body).toMatch(/<button[^>]*data-action="publish"[^>]*disabled/);
      // The field shows the font the problem names, and the problem sits right under it (sheet 6).
      expect(body).toMatch(/<option value="Inter" selected>Inter<\/option>/);
      expect(body).toMatch(
        /data-action="font"[\s\S]*?<\/form>\s*<div data-refresh="check">\s*<div class="lanstage-notice lanstage-notice--down"/,
      );
      expect(body).not.toContain("theme.yaml#");
    });

    it("lets a draft without CSS changes publish at once", async () => {
      await t.fresh();
      const body = (await page("/theming/studio/yours")).body;
      expect(body).toMatch(/<button[^>]*data-action="publish"/);
      expect(body).not.toContain("data-needs-preview");
    });

    it("holds Publish for the preview when the draft's CSS differs from the current", async () => {
      const res = await putPackage(t.h, await demoZip("terminal"), { session: "embedder" });
      expect(res.statusCode).toBe(200);
      const body = (await page("/theming/studio/yours")).body;
      expect(body).toMatch(/<button[^>]*data-needs-preview[^>]*disabled/);
    });

    it("no longer holds Publish once the same CSS is published", async () => {
      let res = await putPackage(t.h, await demoZip("terminal"), { session: "embedder" });
      const version = res.json<DraftBody>().draft_version;
      // An imported package publishes once the studio's fit check of it found nothing (#1592).
      await send(t.h, "PUT", "/api/theming/draft/fit", { draft_version: version, problems: [] });
      res = await send(
        t.h,
        "POST",
        "/api/theming/draft/publish",
        { draft_version: version },
        { session: "embedder" },
      );
      expect(res.statusCode).toBe(201);
      res = await send(t.h, "POST", "/api/theming/draft", { from: "current" });
      expect(res.statusCode).toBe(201);
      const body = (await page("/theming/studio/yours")).body;
      expect(body).toMatch(/<button[^>]*data-action="publish"/);
      expect(body).not.toContain("data-needs-preview");
    });

    it("disables Publish for a draft with an error and lists the problem", async () => {
      const draft = await t.fresh();
      const res = await t.put("images/bad.png", draft.draft_version, Buffer.from("not a png"));
      expect(res.statusCode).toBe(200);
      const body = (await page("/theming/studio/yours")).body;
      expect(body).toMatch(/<button[^>]*data-action="publish"[^>]*disabled/);
      expect(body).toContain("images/bad.png");
      expect(body).toContain("Can&#39;t publish yet");
    });
  });

  describe("the advanced page", () => {
    it("offers every token as a control in words and the problems, with no CSS editor", async () => {
      const draft = await t.fresh();
      const body = (await page("/theming/studio/advanced")).body;
      expect(body).toContain('data-action="tokens"');
      for (const c of ADVANCED_CONTROLS) {
        expect(body, c.token).toContain(`name="${c.token}"`);
        expect(body, c.token).toContain(`data-var="${c.cssVar}"`);
      }
      expect(body).toMatch(/<input[^>]*name="colors.text_muted"[^>]*type="color"/);
      expect(body).toContain("Quiet text");
      expect(body).toMatch(/<input[^>]*name="sizes.radius"[^>]*type="range"/);
      // The level, speed and strength are no theme control (plan issue-784 D22).
      for (const none of ["motion", "motion_style.speed", "motion_style.intensity"])
        expect(body).not.toContain(`name="${none}"`);
      expect(body).toContain("Glow and tracing border");
      // No CSS editor (#1592): own CSS lives only in theme packages.
      expect(body).not.toContain('class="lanstage-studio-editor__text"');
      expect(body).not.toContain("Your CSS");
      expect(body).toContain('data-action="font-add"');
      expect(body).toContain(`data-draft-version="${draft.draft_version}"`);
      expect(body).toContain("Ready to publish");
      // The preview column, as on every depth (D2).
      expect(body).toContain("iframe");
      expect(body).toContain('name="import"');
      expect(/<p class="lanstage-pagehead__desc">([\s\S]*?)<\/p>/.exec(body)?.[1]).toBe(
        "The theme beyond Make it yours: set each colour, font and size by hand, add your own fonts and picture, or edit the files of the theme.",
      );
      expect(body).toMatch(/<p class="lanstage-studio-status">[\s\S]*Nothing published yet/);
    });

    it("offers the way back to simple only for an advanced draft", async () => {
      const draft = await t.fresh();
      expect((await page("/theming/studio/advanced")).body).not.toContain('data-action="simple"');
      const res = await send(t.h, "PATCH", "/api/theming/draft/tokens", {
        draft_version: draft.draft_version,
        tokens: { sizes: { radius: "0px" } },
      });
      expect(res.json<{ mode: string }>().mode).toBe("advanced");
      expect((await page("/theming/studio/advanced")).body).toContain('data-action="simple"');
    });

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

    it("still opens a new look for a box its layouts place in the template editor", async () => {
      const res = await putPackage(t.h, await demoZip("terminal"), { session: "embedder" });
      expect(res.statusCode).toBe(200);
      const fresh = (await page("/theming/studio/advanced?new=clock")).body;
      expect(fresh).toContain('data-path="templates/clock-look.mustache"');
      expect(fresh).toContain('data-widget="clock"');
      expect(fresh).not.toContain('data-listed="1"');
    });

    it("shows no own CSS part for a theme without CSS", async () => {
      await t.fresh();
      expect((await page("/theming/studio/advanced")).body).not.toContain(
        "lanstage-studio-own-css",
      );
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
      expect(failed).toContain('data-fit-check="failed"');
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

    it("asks for the brand kit before the way back to simple, which needs a brand", async () => {
      const res = await putPackage(t.h, await demoZip("terminal"), { session: "embedder" });
      expect(res.statusCode).toBe(200);
      const body = (await page("/theming/studio/advanced")).body;
      expect(body).not.toContain('data-action="simple"');
      expect(body).toContain("Save the brand kit first");
    });

    it("lets Import start a draft when there is none, from the gallery", async () => {
      const body = (await page("/theming/studio/")).body;
      expect(body).toContain('data-action="import"');
      expect(body).not.toContain("data-draft-version");
    });
  });

  describe("the history page", () => {
    it("lists the revisions newest first, each with a one-click restore but the current", async () => {
      await publish((await t.fresh()).draft_version);
      await publish((await t.fresh()).draft_version);
      const body = (await page("/theming/studio/history")).body;
      expect(body).toContain('data-current-revision="2"');
      expect(body.indexOf("Revision 2")).toBeLessThan(body.indexOf("Revision 1"));
      expect(body).toContain('data-action="restore" data-revision="1"');
      expect(body).not.toContain('data-revision="2"');
      expect(body).toContain('href="/api/theming/revisions/1/package"');
    });

    it("marks a pinned revision", async () => {
      await publish((await t.fresh()).draft_version);
      await withTenant("alpha", () =>
        t.h.db.tenant((c) => c.query(`INSERT INTO theming_pins (theme_revision) VALUES (1)`)),
      );
      const body = (await page("/theming/studio/history")).body;
      await withTenant("alpha", () => t.h.db.tenant((c) => c.query(`DELETE FROM theming_pins`)));
      expect(body).toContain("Pinned");
      // #782 B0: the chip says what a pin means.
      expect(pageProblems(body)).toEqual([]);
      expect(body).toContain("Screens are pinned to this revision");
    });

    it("pages with before", async () => {
      for (let i = 0; i < 3; i++) await publish((await t.fresh()).draft_version);
      const body = (await page("/theming/studio/history?before=2")).body;
      expect(body).toContain("Revision 1");
      expect(body).not.toContain("Revision 3");
    });

    it("offers older revisions only when there are some", async () => {
      // Retention keeps exactly a page (20), so a full page alone must not offer more.
      for (let i = 0; i < 21; i++) await publish((await t.fresh()).draft_version);
      let body = (await page("/theming/studio/history")).body;
      expect(body).toContain("Revision 21");
      expect(body).toContain("Revision 2<");
      expect(body).not.toContain("Older revisions");
      body = (await page("/theming/studio/history?before=2")).body;
      expect(body).toContain("No older revisions");
      expect(body).not.toContain("Nothing published yet");

      // A pinned older revision is kept beyond the 20, so it is a page further.
      await withTenant("alpha", () =>
        t.h.db.tenant((c) => c.query(`INSERT INTO theming_pins (theme_revision) VALUES (2)`)),
      );
      await publish((await t.fresh()).draft_version);
      body = (await page("/theming/studio/history")).body;
      await withTenant("alpha", () => t.h.db.tenant((c) => c.query(`DELETE FROM theming_pins`)));
      expect(body).not.toContain("Revision 2<");
      expect(body).toContain('href="/theming/studio/history?before=3"');
    });

    it("says so when nothing is published yet", async () => {
      const body = (await page("/theming/studio/history")).body;
      expect(body).toContain("Nothing published yet");
      expect(body).toContain('data-current-revision="0"');
    });
  });

  it("shows the draft logo on Make it yours", async () => {
    const draft = await t.fresh();
    let res = await t.put("images/logo.png", draft.draft_version, await png("#ff0000", 16));
    res = await send(t.h, "PUT", "/api/theming/draft/brand", {
      draft_version: res.json<DraftBody>().draft_version,
      logo: "images/logo.png",
      primary: "#3b82f6",
      accent: "#f59e0b",
      scheme: "dark",
    });
    expect(res.statusCode).toBe(200);
    const body = (await page("/theming/studio/yours")).body;
    expect(body).toMatch(/<img[^>]*src="\/theming\/draft\/[0-9a-f]{64}\.png"/);
    // The kept logo is one void <input>: an end tag is invalid HTML and leaves a second input.
    expect(body).toContain('<input type="hidden" name="logo" value="images/logo.png">');
    expect(body).not.toContain("</input");
    expect(body).not.toContain("</img");
  });
});
