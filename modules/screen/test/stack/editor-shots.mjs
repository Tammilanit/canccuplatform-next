// The zone and content editors' states of #540 and #542, shot after the box editor's on the same
// demo fixture (studio-shots.mjs): the photo wall's seconds refused, Choose files reached with the
// keyboard, the Dashboard's tab with the zone's pool (#923), and a zone whose layout is gone, saved for its shots and put back after them.
import { expect } from "./client.mjs";
import { saveZone } from "./fixture.mjs";

const DESK = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
// A saved size for Pulse's hero that the editor must not draw once the zone's layout is gone.
const STALE_HERO = { column: 1, row: 2, columns: 6, rows: 10 };

/** Name, path, viewport and what the page does before its shot; `gone` ones on the saved zone. */
export const EDITOR_PAGES = [
  ["screen-zone-photo-refused", "/admin/screen/zones/main", DESK, "refuse"],
  ["screen-content-upload-focus", "/admin/screen/content", DESK, "focus"],
  // Another layout's boxes under its tab, with a box's pin and the zone's pool (#923, sheet 01).
  ["screen-zone-editing-dashboard", "/admin/screen/zones/main?edit=dashboard", DESK, "pool"],
  ["screen-zone-editing-dashboard-phone", "/admin/screen/zones/main?edit=dashboard", PHONE, "pool"],
  ["screen-zone-layout-missing", "/admin/screen/zones/main", DESK, "gone"],
  ["screen-zone-layout-missing-phone", "/admin/screen/zones/main", PHONE, "gone"],
  // The living layout (#1496): Living first in the gallery, the shape and why under the name, and
  // the crew's remote with the first zone's Hold menu open, Let go beside Hold on a held zone, on
  // the main zone made living for them.
  ["screen-zone-living", "/admin/screen/zones/main", DESK, "living"],
  ["screen-zone-living-phone", "/admin/screen/zones/main", PHONE, "living"],
  ["screen-live-hold", "/admin/screen/live", DESK, "hold"],
  ["screen-live-hold-phone", "/admin/screen/live", PHONE, "hold"],
  // Delete zone asks on the page first (#1603, beside confirm-390.png); Escape keeps the zone.
  ["screen-zone-delete-ask", "/admin/screen/zones/main", DESK, "ask"],
  ["screen-zone-delete-ask-phone", "/admin/screen/zones/main", PHONE, "ask"],
];
/** The steps each saved zone's shots take: the rest run on the zone as the fixture has it. */
const SAVED = { gone: "gone", living: "living", hold: "living" };
/** What a living zone's `regions` keep: the settings for every shape (contracts/screen.md, The living layout). */
const SHARED = ["role", "rotation", "indicator", "dwell_seconds", "skip_empty", "idle"];

/** `ready` is the Studio pages' own wait (studio-shots.mjs); it presses Preview where there is one. */
const steps = (ready) => ({
  // Preview, pressed by `ready`, stops at the out-of-range seconds with the notice's reason.
  refuse: async (page) => {
    // The hero's wall is part of its own list (#923, sheet 01).
    await page.click('section[data-region="hero"] label[for="lanstage-studio-r-hero-own"]');
    await page.fill('section[data-region="hero"] [name=photo_seconds]', "4");
    await ready(page);
    await page.locator(".lanstage-studio-notice:not([hidden])").waitFor({ timeout: 5000 });
  },
  // Into the visually hidden input by Tab, so its button shows the keyboard's focus ring.
  focus: async (page) => {
    await ready(page);
    await page.locator("[data-upload-input]").focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
  },
  pool: async (page) => {
    await ready(page);
    await page.locator("[data-pool]").waitFor({ timeout: 5000 });
  },
  living: async (page) => {
    await ready(page);
    await page
      .locator('[data-layout-pick="living"][aria-current="true"]')
      .waitFor({ timeout: 5000 });
  },
  hold: async (page) => {
    await ready(page);
    await page.locator("[data-hold-menu]").first().click();
    await page.locator(".lanstage-studio-hold:not([hidden])").first().waitFor({ timeout: 5000 });
  },
  ask: async (page) => {
    await ready(page);
    await page.locator(".lanstage-studio-remove button").click();
    await page.locator(".lanstage-ask").waitFor({ timeout: 5000 });
  },
  // Preview draws the Pulse the warning names; a refusal above it would contradict it (#540).
  gone: async (page) => {
    await ready(page);
    const said = page.locator(".lanstage-studio-notice:not([hidden])");
    if ((await said.count()) > 0) throw new Error(`Preview refused: ${await said.textContent()}`);
  },
});

/** What a step puts back after its shot: a question answered Keep it. */
const AFTER = {
  ask: async (page) => {
    await page.keyboard.press("Escape");
    await page.locator(".lanstage-ask").waitFor({ state: "detached", timeout: 5000 });
  },
};

export async function editorShots({ demo, shot, ready }) {
  const how = steps(ready);
  const take = async (saved) => {
    for (const [name, path, viewport, step] of EDITOR_PAGES)
      if ((SAVED[step] ?? null) === saved)
        await shot(name, path, viewport, { ready: how[step], after: AFTER[step] });
  };
  await take(null);
  const main = expect(await demo.call("GET", "/api/screen/zones/main"), 200, "the main zone").body;
  const regions = main.regions ?? {};
  try {
    const shared = Object.fromEntries(Object.entries(regions).map(([id, set]) => [id, Object.fromEntries(Object.entries(set).filter(([k]) => SHARED.includes(k)))])); // prettier-ignore
    await saveZone(demo, "main", { layout_id: "living", regions: shared });
    await take("living");
  } finally {
    await saveZone(demo, "main", { layout_id: main.layout_id, regions });
  }
  try {
    await saveZone(demo, "main", {
      layout_id: "retired_layout",
      regions: { ...regions, hero: { ...regions.hero, area: STALE_HERO } },
    });
    await take("gone");
  } finally {
    await saveZone(demo, "main", { layout_id: main.layout_id, regions });
  }
}
