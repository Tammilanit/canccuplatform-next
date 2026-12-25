/// <reference lib="dom" />
/**
 * The organiser looks over each of the eight demo themes (#1600), in Chromium at 390 and 1280 px:
 * the shell and its shared parts with the theme's admin tokens and their look rules, as
 * `/theming/current/admin-tokens.css` serves them, pass the organiser pages' contrast check in
 * every look: 4.5:1 for text (7:1 in high contrast), 3:1 for a control's edge. Where an event
 * colour would not read, the look's own is used.
 */
import { readFile, readdir } from "node:fs/promises";
import { button, card, field, healthBadge, html, notice, shellPage } from "@lanstage/ui";
import { contrastProblems } from "@lanstage/ui/contrast-check.js";
import { afterAll, describe, expect, it } from "vitest";
import { adminLooksCss } from "../src/looks.js";
import { parseManifest } from "../src/manifest.js";
import { adminTokens, manifestCss, manifestTokens } from "../src/tokens.js";
import { launch } from "./chromium.js";

const browser = await launch();
const THEMES = new URL("../../../events/demo/themes/", import.meta.url);
const UI_CSS = await readFile(new URL("../node_modules/@lanstage/ui/ui.css", import.meta.url), "utf8"); // prettier-ignore
const NAMES = (await readdir(THEMES, { withFileTypes: true }))
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

/** The admin tokens and their look rules, as theming serves them for this theme. */
async function adminCss(name: string): Promise<string> {
  const parsed = parseManifest(await readFile(new URL(`${name}/theme.yaml`, THEMES)));
  if (!parsed.ok) throw new Error(parsed.why);
  const tokens = adminTokens(manifestTokens(parsed.manifest));
  return manifestCss(parsed.manifest, tokens) + adminLooksCss(tokens.colors);
}

const BODY = html`${card({
    title: "Settings",
    body: html`${field({ name: "title", label: "Title", value: "Demo", hint: "Shown on screens" })}
      <p class="lanstage-cluster">
        ${button({ label: "Save" })}${button({ label: "Preview", variant: "secondary" })}${button({ label: "Delete", variant: "danger" })}
      </p>`,
  })}
  ${notice({ kind: "warn", title: "Two items have no end time", text: "Opening words." })}
  ${notice({ kind: "down", title: "The bot is not in your Discord", text: "Connect it." })}
  <p class="lanstage-cluster">
    ${healthBadge("ok")}${healthBadge("degraded")}${healthBadge("down")}
  </p>
  <p>Plain text with <a href="#">a link</a>. <span class="lanstage-muted">Muted words.</span></p>`;

describe.skipIf(browser === undefined)("the looks over the demo themes", () => {
  afterAll(() => browser?.close());

  for (const name of NAMES) {
    for (const look of ["dark", "light", "contrast"] as const) {
      it(`${name} in ${look} passes the contrast check at 390 and 1280 px`, async () => {
        if (browser === undefined) return;
        const doc = String(
          shellPage({
            title: "Settings",
            description: "The event's settings.",
            body: BODY,
            event: { name: "Demo Event", status: "live", timeZone: "UTC" },
            session: { userName: "Demo Organiser", rights: new Set(["admin.settings.read"]), look },
          }),
        )
          .replace(/<link rel="stylesheet"[^>]*>/g, "")
          .replace(
            "</head>",
            `<style>${UI_CSS}</style><style>${await adminCss(name)}</style></head>`,
          )
          .replace(/<script[^>]*><\/script>/g, "")
          .replace(/<img[^>]*>/g, "");
        for (const width of [390, 1280]) {
          const page = await browser.newPage({ viewport: { width, height: 900 } });
          try {
            await page.setContent(doc);
            const found = await page.evaluate(contrastProblems, look === "contrast" ? 7 : 4.5);
            expect(found, `${name} ${look} ${width}`).toEqual([]);
          } finally {
            await page.close();
          }
        }
      });
    }
  }
});
