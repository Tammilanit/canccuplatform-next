// The polish's knobs and a theme's own CSS in the Theme studio (group `theming`; #1592): Advanced at
// 390 and 1280 px with own CSS (Level up, shown read-only with Export and Remove it) and without
// (Default, its Box looks with the three knobs), then the knobs at their ends in Default and
// Synthwave at 1920 × 1080: no glow, no tint and opaque boxes, then a strong glow and tint over
// see-through boxes, in the screen preview beside them, which is screen's player. Taken inside
// draftShots, on its draft.
import { SESSION, expect } from "../modules/screen/test/stack/client.mjs";
import { DESK, PHONE } from "./demo-screenshots-shot.mjs";

const HD = { width: 1920, height: 1080 };
const ADVANCED = "/theming/studio/advanced";
const SCREEN_PREVIEW = "iframe[data-screen-preview]";
const LOW = { glow: "none", tint: "none", boxes: "opaque" };
const HIGH = { glow: "strong", tint: "strong", boxes: "see_through" };

export const KNOB_SHOTS = [
  ["theming-studio-own-css-1280", DESK, { preset: "level-up", scheme: "sunset", at: "own-css" }],
  ["theming-studio-own-css-390", PHONE, { preset: "level-up", scheme: "sunset", at: "own-css" }],
  ["theming-studio-knobs-1280", DESK, { preset: "default", scheme: "night", at: "looks" }],
  ["theming-studio-knobs-390", PHONE, { preset: "default", scheme: "night", at: "looks" }],
  ...[
    ["default", "night"],
    ["synthwave", "sunset"],
  ].flatMap(([preset, scheme]) =>
    [
      ["low", LOW],
      ["high", HIGH],
    ].map(([end, polish]) => [
      `theming-knobs-${preset}-${end}`,
      HD,
      { preset, scheme, polish, at: "looks" },
    ]),
  ),
];

/** The dry run's lines. */
export const knobsListed = (at) =>
  KNOB_SHOTS.map(
    ([name, { width, height }, o]) =>
      `  ${name}.png  ${at(ADVANCED)}  (${width}×${height}, ${o.preset} · ${o.scheme}${o.polish ? `, ${Object.values(o.polish).join(" · ")}` : ""})`,
  );

/** The preview has drawn a box of the zone (any but the idle logo), then the part is in view. */
const shown = (part) => async (page) => {
  await page.waitForFunction(
    (sel) => document.querySelector(sel)?.getAttribute("src")?.startsWith("/screen/zones/"),
    SCREEN_PREVIEW,
    { timeout: 15000 },
  );
  await page
    .frameLocator(SCREEN_PREVIEW)
    .locator(".lanstage-region > .lanstage-widget.lanstage-is-active:not(.lanstage-widget--logo)")
    .first()
    .waitFor({ timeout: 40000 });
  await page.locator(`#lanstage-studio-${part}`).scrollIntoViewIfNeeded();
  // The own CSS's first file opened, so its read-only text shows.
  if (part === "own-css") await page.locator("#lanstage-studio-own-css details > summary").first().click();
  await page.waitForTimeout(1500);
};

/** Applies each shot's look and knobs to the draft and shoots it; answers the draft's version. */
export async function knobShots({ demo, shot }, from) {
  let version = from;
  for (const [name, viewport, o] of KNOB_SHOTS) {
    const applied = await demo.call("PUT", "/api/theming/draft/preset", {
      body: { preset: o.preset, scheme: o.scheme, draft_version: version },
    });
    version = expect(applied, 200, `${o.preset} · ${o.scheme}`).body.draft_version;
    if (o.polish !== undefined) {
      const set = await demo.call("PATCH", "/api/theming/draft/tokens", {
        body: { draft_version: version, tokens: { polish: o.polish } },
      });
      version = expect(set, 200, `the knobs of ${name}`).body.draft_version;
    }
    await shot(name, ADVANCED, viewport, SESSION, { fullPage: false, ready: shown(o.at) });
  }
  return version;
}
