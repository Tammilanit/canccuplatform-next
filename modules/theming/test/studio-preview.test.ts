/**
 * The Studio's preview surfaces, the draft's CSS they link, the starting points and the static
 * files (plan issue-185 D7, D9; contracts/theming.md, Draft, preview, publish).
 */
import { describe, expect, it } from "vitest";
import { withTenant } from "@lanstage/kit";
import { draftFiles, png } from "./drafting.js";
import type { DraftBody } from "./drafting.js";
import { DATABASE_URL, code, get, send } from "./helpers.js";
import { demoZip, putPackage } from "./packaging.js";

const SURFACE_CSP = /frame-ancestors 'self'/;

describe.skipIf(!DATABASE_URL)("the Studio previews", () => {
  const t = draftFiles();
  const as = (path: string, session = "admin") => get(t.h, path, { session });
  const links = (body: string): string[] =>
    [...body.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1] ?? "");

  /** Lists a CSS file in the draft's theme.yaml, as a package upload would. */
  const listCss = (path: string) =>
    withTenant("alpha", () =>
      t.h.db.tenant((c) =>
        c.query(
          `UPDATE theming_drafts SET manifest = manifest || jsonb_build_object('css', jsonb_build_array($1::text))`,
          [path],
        ),
      ),
    );

  /** A draft from the terminal starting point: CSS, fonts, a logo. */
  const terminal = async (): Promise<DraftBody> => {
    const res = await putPackage(t.h, await demoZip("terminal"), { session: "embedder" });
    expect(res.statusCode).toBe(200);
    return res.json<DraftBody>();
  };

  describe("the surfaces", () => {
    it("are surface pages, framed only by the event's own pages and never cached", async () => {
      for (const surface of ["screen", "hub", "admin", "discord"]) {
        const res = await as(`/theming/studio/preview/${surface}`);
        expect(res.statusCode, surface).toBe(200);
        expect(res.headers["content-security-policy"]).toMatch(SURFACE_CSP);
        expect(res.headers["cache-control"]).toBe("no-store");
        expect(res.headers["x-content-type-options"]).toBe("nosniff");
        // Only the live preview's own script, which takes the Studio's token values (issue-784 D3).
        expect(res.body.match(/<script[^>]*>/g), surface).toEqual([
          '<script src="/theming/studio/static/preview-live.js">',
        ]);
      }
    });

    it("need theming.theme.write", async () => {
      expect((await as("/theming/studio/preview/screen", "reader")).statusCode).toBe(403);
      const noRole = await as("/theming/studio/preview/screen", "member");
      expect(noRole.headers.location).toBe("/admin/sign-in");
      expect((await as("/theming/studio/preview/screen", "")).statusCode).toBe(303);
    });

    it("answer 404 for a surface there is none of", async () => {
      expect((await as("/theming/studio/preview/billboard")).statusCode).toBe(404);
      // Names an object inherits are no surface either.
      for (const name of ["toString", "constructor", "__proto__"]) {
        expect((await as(`/theming/studio/preview/${name}`)).statusCode).toBe(404);
      }
    });

    it("show the current theme without lanstage_theme=draft", async () => {
      await terminal();
      const res = await as("/theming/studio/preview/screen");
      const current = await get(t.h, "/api/theming/current");
      const theme = current.json<{ tokens_css_url: string }>();
      expect(links(res.body)).toEqual([
        "/theming/studio/static/ui.css",
        "/theming/current/tokens.css",
        "/theming/studio/static/preview.css",
        theme.tokens_css_url,
      ]);
      expect(res.body).toContain("lanstage-surface--screen");
    });

    it("show the draft with lanstage_theme=draft: its tokens, its CSS and its logo", async () => {
      const draft = await terminal();
      const v = draft.draft_version;
      const res = await as(`/theming/studio/preview/screen?lanstage_theme=draft&v=${v}`);
      expect(links(res.body)).toEqual([
        "/theming/studio/static/ui.css",
        "/theming/current/tokens.css",
        "/theming/studio/static/preview.css",
        `/theming/studio/draft/tokens.css?v=${v}`,
        `/theming/studio/draft/theme.css?v=${v}`,
      ]);
      expect(res.body).toMatch(
        /class="lanstage-header__logo" src="\/theming\/draft\/[0-9a-f]{64}\.svg"/,
      );
      expect(res.body).toContain("lanstage-layout");
      expect(res.body).toContain("lanstage-widget");
    });

    it("show the current theme for lanstage_theme=draft while there is no draft", async () => {
      const res = await as("/theming/studio/preview/hub?lanstage_theme=draft&v=3");
      expect(links(res.body).some((l) => l.startsWith("/theming/studio/draft/"))).toBe(false);
      expect(res.body).toContain("lanstage-surface--hub");
    });

    it("draw the organiser pages as they are: the shell with the draft's admin tokens", async () => {
      const draft = await terminal();
      const v = draft.draft_version;
      const res = await as(`/theming/studio/preview/admin?lanstage_theme=draft&v=${v}`);
      // Every organiser page links the event's admin tokens (#432), so the preview does, the
      // draft's after the current ones.
      expect(links(res.body)).toEqual([
        "/theming/studio/static/ui.css",
        "/theming/current/admin-tokens.css",
        "/theming/studio/static/preview.css",
        `/theming/studio/draft/admin-tokens.css?v=${v}`,
      ]);
      expect(res.body).toContain("lanstage-surface--admin");
      expect(res.body).toContain('class="lanstage-header"');
      expect(res.body).toContain('class="lanstage-tabs"');
    });

    it("draw the hub's Now card without a badge that means nothing", async () => {
      const res = await as("/theming/studio/preview/hub");
      expect(res.body).not.toContain("lanstage-badge--ok");
      expect(res.body).toContain("lanstage-badge--late");
      expect(res.body).toContain("Turn on alerts");
    });

    it("draw the hub under its one menu, as every attendee page is (#1555)", async () => {
      const res = await as("/theming/studio/preview/hub");
      expect(res.body).toContain('<header class="lanstage-hubhead">');
      expect(res.body).toContain('aria-current="page" data-hub="now"');
      expect(res.body).not.toContain('class="lanstage-header"');
      // The bell's live count would read the organiser's own news into the draft's preview.
      expect(res.body).toContain('class="lanstage-hubbell"');
      expect(res.body).not.toContain("bell.js");
    });

    it("draw the Discord card in the embed colour, the primary's unless the brand sets one", async () => {
      const draft = await t.fresh();
      let res = await as("/theming/studio/preview/discord?lanstage_theme=draft");
      expect(res.body).toContain('fill="#3b82f6"');
      res = await send(t.h, "PUT", "/api/theming/draft/brand", {
        draft_version: draft.draft_version,
        primary: "#3b82f6",
        accent: "#f59e0b",
        scheme: "dark",
        embed_color: "#12ab34",
      });
      expect(res.statusCode).toBe(200);
      res = await as("/theming/studio/preview/discord?lanstage_theme=draft");
      expect(res.body).toContain('fill="#12ab34"');
      // A whole embed: who posts it, the message and its text, as the bot sends it.
      expect(res.body).toContain('class="lanstage-preview-discord__author"');
      expect(res.body).toContain("Dinner is 15 min late");
    });
  });

  describe("the draft's CSS", () => {
    it("serves the draft's tokens and admin tokens, never cached", async () => {
      const draft = await t.fresh();
      const res = await send(t.h, "PUT", "/api/theming/draft/brand", {
        draft_version: draft.draft_version,
        primary: "#1e1b4b",
        accent: "#f59e0b",
        scheme: "light",
      });
      expect(res.statusCode).toBe(200);
      const tokens = await as("/theming/studio/draft/tokens.css");
      expect(tokens.statusCode).toBe(200);
      expect(tokens.headers["content-type"]).toMatch(/^text\/css/);
      expect(tokens.headers["cache-control"]).toBe("no-store");
      expect(tokens.headers["x-content-type-options"]).toBe("nosniff");
      expect(tokens.body).toContain("--lanstage-color-background: #f8fafc;");
      const admin = await as("/theming/studio/draft/admin-tokens.css");
      expect(admin.body).toContain(":root");
    });

    it("compiles the draft's CSS with its files at their draft addresses", async () => {
      const draft = await t.fresh();
      let res = await t.put("images/bg.png", draft.draft_version, await png());
      res = await t.put(
        "css/a.css",
        res.json<DraftBody>().draft_version,
        Buffer.from(".lanstage-page { background: url(images/bg.png); }"),
      );
      expect(res.statusCode).toBe(200);
      await listCss("css/a.css");
      const css = await as("/theming/studio/draft/theme.css");
      expect(css.statusCode).toBe(200);
      expect(css.body).toContain("@layer lanstage-theme");
      expect(css.body).toMatch(/url\("?\/theming\/draft\/[0-9a-f]{64}\.png"?\)/);
      expect(css.body).not.toContain("/theming/a/");
    });

    it("answers no_draft without a draft and 404 for another name", async () => {
      expect(code(await as("/theming/studio/draft/tokens.css"))).toBe("no_draft");
      await t.fresh();
      expect((await as("/theming/studio/draft/other.css")).statusCode).toBe(404);
      expect((await as("/theming/studio/draft/theme.css")).body).toBe("");
    });

    it("needs theming.theme.write and keeps every event's draft its own", async () => {
      await terminal();
      expect((await as("/theming/studio/draft/theme.css", "member")).statusCode).toBe(403);
      const other = await get(t.h, "/theming/studio/draft/theme.css", {
        host: "beta.test",
        session: "admin",
      });
      expect(code(other)).toBe("no_draft");
    });

    it("serves a draft whose CSS fails as no CSS at all", async () => {
      const draft = await t.fresh();
      const res = await t.put("css/a.css", draft.draft_version, Buffer.from("@import 'x.css';"));
      expect(res.statusCode).toBe(200);
      await listCss("css/a.css");
      const css = await as("/theming/studio/draft/theme.css");
      expect(css.statusCode).toBe(200);
      expect(css.body).toBe("");
    });
  });

  describe("the starting points", () => {
    it("serve each demo theme as a package the upload takes", async () => {
      for (const name of ["default", "terminal", "level-up"]) {
        const zip = await as(`/theming/studio/starters/${name}.zip`);
        expect(zip.statusCode, name).toBe(200);
        expect(zip.headers["content-type"]).toBe("application/zip");
        const draft = await as("/api/theming/draft");
        const version =
          draft.statusCode === 200 ? draft.json<DraftBody>().draft_version : undefined;
        const res = await putPackage(t.h, zip.rawPayload, {
          session: "embedder",
          ...(version === undefined ? {} : { version }),
        });
        expect(res.statusCode, name).toBe(200);
        expect(res.json<DraftBody>().problems.filter((p) => p.severity === "error")).toEqual([]);
      }
    });

    it("answer 404 for another name and need the right", async () => {
      expect((await as("/theming/studio/starters/other.zip")).statusCode).toBe(404);
      expect((await as("/theming/studio/starters/terminal.zip", "member")).statusCode).toBe(403);
    });
  });

  describe("the static files", () => {
    it("serve ui.css, the Studio's CSS and script, and nothing else", async () => {
      for (const [name, type] of [
        ["ui.css", "text/css"],
        ["studio.css", "text/css"],
        ["studio-previews.css", "text/css"],
        ["preview.css", "text/css"],
        ["studio.js", "text/javascript"],
      ] as const) {
        const res = await as(`/theming/studio/static/${name}`, "");
        expect(res.statusCode, name).toBe(200);
        expect(res.headers["content-type"]).toMatch(new RegExp(`^${type}`));
        expect(res.headers["x-content-type-options"]).toBe("nosniff");
      }
      expect((await as("/theming/studio/static/ui.css", "")).body).toContain(
        "@layer lanstage-base",
      );
      expect((await as("/theming/studio/static/../package.json", "")).statusCode).toBe(404);
      expect((await as("/theming/studio/static/other.js", "")).statusCode).toBe(404);
      for (const name of ["constructor", "toString", "hasOwnProperty"]) {
        expect((await as(`/theming/studio/static/${name}`, "")).statusCode).toBe(404);
      }
    });

    it("keep the preview's own rules under the theme's layer", async () => {
      const css = (await as("/theming/studio/static/preview.css", "")).body;
      expect(css.trim()).toMatch(/^(\/\*[\s\S]*?\*\/\s*)?@layer lanstage-base \{[\s\S]*\}$/);
    });
  });

  it("shows no logo for a draft without one", async () => {
    const draft = await t.fresh();
    await t.put("images/x.png", draft.draft_version, await png());
    const res = await as("/theming/studio/preview/hub?lanstage_theme=draft");
    expect(res.body).not.toContain("lanstage-hubhead__logo");
    expect(res.body).not.toContain('src="/theming/logo"');
  });

  it("shows the draft's logo in the hub's menu, not the live one", async () => {
    const draft = await terminal();
    const res = await as(
      `/theming/studio/preview/hub?lanstage_theme=draft&v=${draft.draft_version}`,
    );
    expect(res.body).toMatch(
      /class="lanstage-hubhead__logo" src="\/theming\/draft\/[0-9a-f]{64}\.svg"/,
    );
    expect(res.body).not.toContain('src="/theming/logo"');
  });
});
