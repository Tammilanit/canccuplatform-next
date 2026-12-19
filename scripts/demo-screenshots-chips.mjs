// The Theme studio's preview chips on the stack (group `theming`; #895): each built-in look
// applied to the draft, Make it yours at 1920 × 1080 with How busy at Quiet and at Live (the time
// of day at Day) and the time of day at Morning and at Late night (How busy at Building), for the
// lead's UX check. Each shot is also the stack test that the chip reaches the stage: it fails
// unless screen's player in the preview draws the draft's own looks, not the published theme's,
// and wears the chip's hype and time of day. Taken inside draftShots, on its draft.
import { SESSION, expect } from "../modules/screen/test/stack/client.mjs";

const HD = { width: 1920, height: 1080 };
const YOURS = "/theming/studio/yours";
const SCREEN_PREVIEW = "iframe[data-screen-preview]";
/** Each built-in look and its first scheme, in the gallery's order (modules/theming/src/presets.ts). */
const LOOKS = [
  ["default", "night"],
  ["daylight", "morning"],
  ["cozy-lan", "fireside"],
  ["esports", "arena"],
  ["level-up", "sunset"],
  ["synthwave", "sunset"],
  ["arcade", "cabinet"],
  ["terminal", "cyan"],
];
/** theming's default looks (modules/theming/src/brand.ts), for a look that names none. */
const DEFAULT_LOOKS = ["glows", "gradient", "particles", "waves"];
const MOMENTS = [
  ["quiet", { scene: "quiet", daypart: "day" }],
  ["live", { scene: "live", daypart: "day" }],
  ["morning", { scene: "building", daypart: "morning" }],
  ["late", { scene: "building", daypart: "late" }],
];

export const CHIP_SHOTS = LOOKS.flatMap(([preset, scheme]) =>
  MOMENTS.map(([moment, chips]) => [
    `theming-chips-${preset}-${moment}`,
    HD,
    { preset, scheme, chips },
  ]),
);
/** The last look with its background kept still: both chip rows greyed, each saying why. */
export const STILL_SHOTS = [["theming-chips-still", HD]];

/** The dry run's lines. */
export const chipsListed = (at) => [
  ...CHIP_SHOTS.map(
    ([name, { width, height }, o]) =>
      `  ${name}.png  ${at(YOURS)}  (${width}×${height}, ${o.preset} · ${o.scheme}, ${o.chips.scene} · ${o.chips.daypart})`,
  ),
  ...STILL_SHOTS.map(
    ([name, { width, height }]) =>
      `  ${name}.png  ${at(YOURS)}  (${width}×${height}, hype and daylight off)`,
  ),
];

/** Both rows greyed and saying why, once the preview has drawn the draft. */
const still = async (page) => {
  await page.waitForFunction(
    (sel) => {
      const frame = document.querySelector(sel);
      return (
        frame?.getAttribute("src")?.startsWith("/screen/zones/") &&
        frame.contentDocument?.querySelector(".lanstage-stage") != null
      );
    },
    SCREEN_PREVIEW,
    { timeout: 15000 },
  );
  for (const name of ["scene", "daypart"]) {
    await page
      .locator(`fieldset:disabled input[name="lanstage-live-${name}"]`)
      .first()
      .waitFor({ state: "attached", timeout: 15000 });
  }
  await page.waitForTimeout(2500);
};

/** Clicks the chips, then waits until the preview's stage wears them over one of `looks`. */
const reached = (looks, chips) => async (page) => {
  await page.waitForFunction(
    (sel) =>
      document
        .querySelector(sel)
        ?.getAttribute("src")
        ?.startsWith("/screen/zones/"),
    SCREEN_PREVIEW,
    { timeout: 15000 },
  );
  for (const [name, value] of Object.entries(chips)) {
    await page
      .locator(`input[name="lanstage-live-${name}"][value="${value}"]`)
      .check({ force: true });
  }
  const stage = page.frameLocator(SCREEN_PREVIEW).locator(".lanstage-stage");
  const want = [
    `lanstage-stage--hype-${chips.scene}`,
    `lanstage-stage--daylight-${chips.daypart}`,
  ];
  try {
    await page.waitForFunction(
      ({ sel, want, looks }) => {
        const doc = document.querySelector(sel)?.contentDocument;
        const classes = doc?.querySelector(".lanstage-stage")?.classList;
        return (
          classes !== undefined &&
          want.every((c) => classes.contains(c)) &&
          looks.some((l) => classes.contains(`lanstage-stage--look-${l}`))
        );
      },
      { sel: SCREEN_PREVIEW, want, looks },
      { timeout: 15000 },
    );
  } catch {
    const seen = await stage.getAttribute("class").catch(() => "no stage");
    throw new Error(
      `the preview's stage is "${seen}", not ${want.join(" ")} over ${looks.join("/")}`,
    );
  }
  // The heat's 1.5 s and the time of day's 2 s fades.
  await page.waitForTimeout(2500);
};

/** Applies each look to the draft and shoots its moments; answers the draft's version. */
export async function chipShots({ demo, shot }, from) {
  let version = from;
  for (const [preset, scheme] of LOOKS) {
    const applied = await demo.call("PUT", "/api/theming/draft/preset", {
      body: { preset, scheme, draft_version: version },
    });
    const draft = expect(applied, 200, `${preset} · ${scheme}`).body;
    version = draft.draft_version;
    const looks = draft.manifest.brand?.backdrop?.looks ?? DEFAULT_LOOKS;
    for (const [name, viewport, o] of CHIP_SHOTS.filter(
      ([, , s]) => s.preset === preset,
    )) {
      await shot(name, YOURS, viewport, SESSION, {
        fullPage: false,
        ready: reached(looks, o.chips),
      });
    }
  }
  if (STILL_SHOTS.length === 0) return version;
  // On Default · Night, whose brand the save takes: Terminal, the last look, is advanced.
  const simple = await demo.call("PUT", "/api/theming/draft/preset", {
    body: { preset: "default", scheme: "night", draft_version: version },
  });
  const plain = expect(simple, 200, "Default · Night").body;
  version = plain.draft_version;
  const brand = plain.manifest.brand ?? {};
  const kept = await demo.call("PUT", "/api/theming/draft/brand", {
    body: {
      draft_version: version,
      primary: brand.primary,
      accent: brand.accent,
      scheme: brand.scheme ?? "dark",
      backdrop: { ...brand.backdrop, hype: false, daylight: false },
    },
  });
  version = expect(kept, 200, "a background kept still").body.draft
    .draft_version;
  for (const [name, viewport] of STILL_SHOTS) {
    await shot(name, YOURS, viewport, SESSION, {
      fullPage: false,
      ready: still,
    });
  }
  return version;
}
