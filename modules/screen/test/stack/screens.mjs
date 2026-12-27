// The screens' screenshots and their readability check (#191, L7, L9): every demo theme on the
// Pulse and the device-state frames, the default theme at 1080p and 4K, landscape and portrait,
// the others at 1080p; the claims of mockup 04, an emergency in the hero and the entrance zone of
// mockup 03 in the default theme. Each PNG is named as the view it shows,
// `theming-<theme>-screen-<view>-<w>x<h>.png`, and fails the run when its text does not read from
// across a hall (readability.mjs). States the demo stack cannot reach (refused, moved, archived, a
// claim from Moments) are the player's own answer to a device answer or a state the page is
// handed, so the frame is the real one. The other built-in layouts (#404, sheet 10) are shot
// landscape in every theme, at 4K in the default one, and Ambient once under an emergency
// takeover, which keeps its fixed red there too. Dashboard is handed sample statistics (#416),
// and shot once as the server draws it while they are missing.
// The Director's strips (#447, director.mjs) are frames a few seconds apart.
// A run takes only the views `only` names, as chosen (screen-views.mjs `chosen`, docs/ci.md#tiers).
import { cleanUp } from "./cleanup.mjs";
import { CLEAR_CHECKS, panelFilled, venueOnOneLine } from "./clear.mjs";
import { expect } from "./client.mjs";
import {
  boxesGivenAway,
  graphsScaled,
  heroInItsBox,
  statsApart,
  stripNamesCountdown,
} from "./dashboard.mjs";
import { DIRECTOR_STRIPS, directorStrip, withDirector } from "./director.mjs";
import { EXTRA_CHECKS, EXTRA_DRAWN, EXTRA_VIEWS, RAIL_HELD, withExtra } from "./handed-extra.mjs";
import { ALL_DASHBOARD_HANDS, FILL_CHECKS, POOL_DRAWN } from "./pool-shots.mjs";
import { LAYOUT_HANDS } from "./layout-hands.mjs";
import { livingStrip, serveSlide, withLiving } from "./living.mjs";
import { publishTheme, saveZone, seedScreens, withQuickVenueRail } from "./fixture.mjs";
import { withFoodClaim } from "./food.mjs";
import {
  MOTION_VIEWS,
  STAGE_VIEWS,
  motionStrip,
  withHeroArt,
  withMotion,
  withStage,
} from "./handed-stage.mjs";
import { withComingHours } from "./coming-hours.mjs";
import {
  CLAIM_OF,
  withHeroItemOnly,
  withCounts,
  withOneScreen,
  withPhoto,
  withHeroShowcase,
  withClaim,
  withTakeover,
  holdStream,
  stillOnline,
} from "./handed.mjs";
import { untouched } from "./frame-shots.mjs";
import { handStates, screenPages, screenShot } from "./screen-pages.mjs";
import {
  THEMES,
  themedViews,
  leanSkips,
  HD,
  sizesOf,
  UNTHEMED,
  CLAIMS,
  LAYOUTS,
  PORTRAIT_SHAPES,
  DEFAULT_LAYOUT_VIEWS,
  FOOD_VIEWS,
  FOOD_SIZES,
  landscapeOf,
  themedLayoutViews,
  NEW_VIEWS,
  SURGE_MS,
  STAGE_FADE_MS,
  nameOf,
  RAIL_FREE,
} from "./screen-views.mjs";
import {
  layout,
  railSettled,
  tickerFitted,
  emergencyIsRed,
  railShowsIdle,
  settle,
} from "./screen-waits.mjs";
import { ANNOUNCE_VIEWS, announceViews, annSettled } from "./announce-levels.mjs";
import { ENGLISH, finnishPass, withoutCrewMessage } from "./finnish-shots.mjs";

export { THEMES, planned } from "./screen-views.mjs";

export async function screenShots({ browser, demo, at, out, fail, ok, cookieOn, only }) {
  // The driver turned Moments' stories off before the run of show, whose items start them
  // (stories.mjs, holdStoriesOff).
  const back = [];
  const devices = [];
  const pair = async (name, zone) => {
    const device = await demo.pair(name, zone);
    devices.push(device);
    return device;
  };
  const pages = screenPages({ browser, cookieOn, fail, only });
  const { open } = pages;
  const take = screenShot({ out, ok, fail });
  // The Finnish pass (finnish-shots.mjs) takes views again under its names and in its language.
  let said = ENGLISH;
  const attempt = (name, run) => pages.attempt(said.name(name), run);
  const shot = async (name, page) => (await said.check(page), take(said.name(name), page));
  const playing = async (name, page) => {
    await stillOnline(page);
    await shot(name, page);
  };

  let threw = false;
  try {
    back.push(await seedScreens(demo, Date.now(), { portrait: true }));
    const main = await pair("Hall left", "main");
    const spare = await pair("Café TV", undefined);
    const entrance = await pair("Entrance", "entrance");
    for (const theme of THEMES) {
      await publishTheme(demo, theme);
      for (const size of sizesOf(theme)) {
        await attempt(nameOf(theme, "pulse", size), () =>
          withQuickVenueRail(demo, () => pulse(theme, size)),
        );
        if (!leanSkips(theme, "unassigned"))
          await attempt(nameOf(theme, "unassigned", size), async () => {
            const { page, close } = await open(size, spare.cookie);
            await page.goto(at("/screen/"));
            await page.waitForSelector(".lanstage-frame--unassigned");
            await settle(page);
            await shot(nameOf(theme, "unassigned", size), page);
            await close();
          });
        if (!leanSkips(theme, "archived"))
          await attempt(nameOf(theme, "archived", size), () =>
            handed(theme, "archived", size, (s) => ({
              ...s,
              tenant: { ...s.tenant, status: "archived" },
            })),
          );
        if (theme === "default")
          for (const view of UNTHEMED)
            await attempt(nameOf(theme, view, size), () =>
              untouched({ demo, open, at, shot, cookie: main.cookie }, view, size),
            );
      }
      // The coming hours' axis and labels in this theme's font (#785), on a hero held on them.
      await attempt(nameOf(theme, "coming-hours", HD[0]), () =>
        handed(theme, "coming-hours", HD[0], withComingHours),
      );
      try {
        for (const size of landscapeOf(theme))
          for (const view of LAYOUTS)
            if (!leanSkips(theme, view))
              await attempt(nameOf(theme, view, size), () => layoutShot(theme, view, size));
        for (const view of PORTRAIT_SHAPES)
          await attempt(nameOf(theme, view, HD[1]), () => layoutShot(theme, view, HD[1]));
        for (const [view, id] of themedLayoutViews(theme))
          await attempt(nameOf(theme, view, HD[0]), () => layoutShot(theme, id, HD[0], view));
        if (theme === "default")
          for (const [view, id] of DEFAULT_LAYOUT_VIEWS)
            await attempt(nameOf(theme, view, HD[0]), () => layoutShot(theme, id, HD[0], view));
        // The announcement's levels (#780): handed as Screen places them, measured, then shot.
        for (const v of announceViews(theme))
          for (const size of v.sizes)
            await attempt(nameOf(theme, v.view, size), async () => {
              await saveZone(demo, "main", { layout_id: v.layout });
              await handed(theme, v.view, size, v.make(Date.now()));
            });
      } finally {
        // The Pulse, as the run holds the main zone (demo-screenshots.mjs, #1496).
        await saveZone(demo, "main", { layout_id: "pulse" });
      }
      // #787's strips and the 2K views (screen-views.mjs), in this theme while published; a view
      // named with its layout is drawn on that layout, with its own hands.
      for (const [view, size, id] of themedViews(theme))
        await attempt(nameOf(theme, view, size), async () => {
          if (id === undefined)
            return handed(theme, view, size, (CLAIM_OF[view] ? withClaim : view.startsWith("living-") ? withLiving : withExtra)(view)); // prettier-ignore
          try {
            await layoutShot(theme, id, size, view);
          } finally {
            await saveZone(demo, "main", { layout_id: "pulse" });
          }
        });
    }
    for (const size of HD) {
      await attempt(nameOf("default", "photo", size), () =>
        handed("default", "photo", size, withPhoto),
      );
      await attempt(nameOf("default", "photo-pop", size), () =>
        handed("default", "photo-pop", size, (s) => withPhoto(s, true)),
      );
      await attempt(nameOf("default", "rail-empty", size), () =>
        handed("default", "rail-empty", size, withHeroItemOnly),
      );
      for (const view of CLAIMS)
        await attempt(nameOf("default", view, size), () =>
          handed("default", view, size, withClaim(view)),
        );
    }
    for (const view of FOOD_VIEWS)
      for (const size of FOOD_SIZES)
        await attempt(nameOf("default", view, size), () =>
          handed("default", view, size, withFoodClaim(view)),
        );
    await attempt(nameOf("default", "entrance", HD[1]), async () => {
      const { page, close } = await open(HD[1], entrance.cookie);
      await page.goto(at("/screen/"));
      await layout(page, HD[1]);
      await page.waitForSelector(".lanstage-widget--checkin_qr img");
      await settle(page);
      await shot(nameOf("default", "entrance", HD[1]), page);
      await close();
    });

    for (const { view, level, pack } of MOTION_VIEWS) {
      await attempt(nameOf("default", view, HD[0]), () =>
        handed("default", view, HD[0], withMotion(level, pack)),
      );
    }
    await attempt(nameOf("default", "pulse-one-screen", HD[0]), () =>
      handed("default", "pulse-one-screen", HD[0], withOneScreen),
    );
    await attempt(nameOf("default", "portrait-right-now", HD[1]), () =>
      handed("default", "portrait-right-now", HD[1], withCounts),
    );
    await attempt(nameOf("default", "portrait-showcase", HD[1]), () =>
      handed("default", "portrait-showcase", HD[1], withHeroShowcase),
    );
    for (const { view, level, surge } of STAGE_VIEWS) {
      await attempt(nameOf("default", view, HD[0]), () =>
        handed("default", view, HD[0], withStage(level, surge, SURGE_MS)),
      );
    }
    await attempt(nameOf("default", "pulse-hero-art", HD[0]), () =>
      handed("default", "pulse-hero-art", HD[0], withHeroArt),
    );
    for (const { view } of DIRECTOR_STRIPS)
      await attempt(nameOf("default", view, HD[0]), () =>
        handed("default", view, HD[0], withDirector(view)),
      );
    for (const view of EXTRA_VIEWS)
      await attempt(nameOf("default", view, HD[0]), () =>
        handed("default", view, HD[0], withExtra(view)),
      );
    const onPulse = (run) => run().finally(() => saveZone(demo, "main", { layout_id: "pulse" }));
    const announced = (view) => ANNOUNCE_VIEWS.find((v) => v.view === view);
    await finnishPass({
      demo,
      attempt,
      wanted: (name) => !only || only.has(name),
      speak: (sayer) => (said = sayer),
      publishTheme,
      nameOf,
      // Each as the English run takes it, above.
      takes: {
        pulse: (theme, view, size) => withQuickVenueRail(demo, () => pulse(theme, size)),
        layout: (theme, view, size, id) => onPulse(() => layoutShot(theme, id, size, view)),
        ambient: (theme, view, size) =>
          onPulse(async () => {
            await saveZone(demo, "main", { layout_id: "ambient" });
            await handed(theme, view, size, withoutCrewMessage);
          }),
        handed: (theme, view, size) => handed(theme, view, size, CLAIM_OF[view] ? withClaim(view) : withExtra(view, "fi")), // prettier-ignore
        food: (theme, view, size) => handed(theme, view, size, withFoodClaim(view)),
        announce: (theme, view, size) =>
          onPulse(async () => {
            await saveZone(demo, "main", { layout_id: announced(view).layout });
            await handed(theme, view, size, announced(view).make(Date.now()));
          }),
        pairing: (theme, view, size) => untouched({ demo, open, at, shot, cookie: main.cookie }, view, size), // prettier-ignore
      },
    });

    /** The Pulse, then identify over it, then the offline marker. */
    async function pulse(theme, size) {
      const { page, close } = await open(size, main.cookie);
      await page.goto(at("/screen/"));
      await layout(page, size);
      await tickerFitted(page, theme === "default" && size === HD[0]);
      await railSettled(page);
      await panelFilled(page);
      if (theme === "default") await venueOnOneLine(page);
      await shot(nameOf(theme, "pulse", size), page);
      expect(
        await demo.call("POST", `/api/screen/devices/${main.id}/commands`, {
          body: { command: "identify" },
        }),
        202,
        "the identify command",
      );
      await page.waitForSelector(".lanstage-identify");
      await shot(nameOf(theme, "identify", size), page);
      // The test pattern Studio sends after a pairing (#783) takes identify's place over the page.
      expect(
        await demo.call("POST", `/api/screen/devices/${main.id}/commands`, {
          body: { command: "test_pattern" },
        }),
        202,
        "the test_pattern command",
      );
      await page.waitForSelector(".lanstage-test-pattern");
      await shot(nameOf(theme, "test-pattern", size), page);
      // The uplink drops: a stream that cannot connect. Going offline in the browser would leave
      // the stream already open connected, and the page would never miss it.
      await page.route("**/api/screen/device/stream", (route) => route.abort());
      await page.reload();
      await layout(page, size);
      await page.waitForSelector(".lanstage-offline-marker", { timeout: 30_000 });
      await settle(page);
      await shot(nameOf(theme, "offline", size), page);
      await close();
    }

    /**
     * The main zone on another built-in layout, as the server composes it. Dashboard is handed
     * the statistics the demo stack has no bot for, and its showcase a spotlight in its hero too,
     * grown as the server grows it for one (a claim from Moments, which the demo stack has not),
     * or at the hero's size for a zone that does not grow it (`dashboard-showcase-small`).
     * `dashboard-waiting` is the server's own Dashboard without them.
     */
    async function layoutShot(theme, id, size, view = id) {
      await saveZone(demo, "main", { layout_id: id });
      const hands = ALL_DASHBOARD_HANDS[view] ?? LAYOUT_HANDS[view];
      if (hands !== undefined) return handed(theme, view, size, hands);
      if (view === "ambient-takeover") return handed(theme, view, size, withTakeover);
      if (view === "ambient-online") return handed(theme, view, size, withCounts);
      if (view === "ambient-showcase") return handed(theme, view, size, withHeroShowcase);
      const { page, close } = await open(size, main.cookie);
      await page.goto(at("/screen/"));
      // A held shape on a portrait screen draws its `_portrait` variant (#1496).
      await page.waitForSelector(`.lanstage-layout--${id}, .lanstage-layout--${id}_portrait`, { timeout: 30_000 }); // prettier-ignore
      await railSettled(page);
      if (view === "dashboard-waiting") await boxesGivenAway(page);
      if (view === "hero") await panelFilled(page);
      await shot(nameOf(theme, view, size), page);
      await close();
    }

    /**
     * The surge's strip: the stage before the tint (the state as the server had it a moment
     * earlier), while it holds with the game's art, and after it ended on the screen's own clock.
     */
    async function surgeStrip(page, theme, view, size, close, race) {
      await page.waitForSelector(".lanstage-stage--art");
      await page.waitForTimeout(STAGE_FADE_MS + 200);
      await playing(nameOf(theme, `${view}-during`, size), page);
      await page.waitForFunction(() => !document.querySelector(".lanstage-stage--tinted"), null, {
        timeout: SURGE_MS + 5000,
      });
      await page.waitForTimeout(STAGE_FADE_MS + 200);
      await playing(nameOf(theme, `${view}-after`, size), page);
      await close();
      if (race.lost) return;
      // Before: the same stage at the same level, no box asking yet.
      await handed(theme, `${view}-before`, size, withStage("lively", false));
    }

    /**
     * The page handed a changed state, its stream held open and empty so nothing replaces it. A
     * state that cannot be handed (an answer not JSON, a `change` that throws) fails the view with
     * its own error, not with the layout wait it would otherwise run out.
     */
    async function handed(theme, view, size, change) {
      const { page, close } = await open(size, main.cookie);
      // The server picks the layout of the orientation a heartbeat reports, so the page first plays
      // as it is, and the state handed to it then has its layout.
      if (view !== "archived") {
        await page.goto(at("/screen/"));
        await layout(page, size);
      }
      await holdStream(page);
      const { unhanded, close: closeView } = await handStates(page, close, said.hand(change));
      // When `unhanded` wins, `shown` runs on: `race.lost` keeps it from opening another page
      // after the run's cleanup closed every page (stage-surge's "-before").
      const race = { lost: false };
      await Promise.race([
        shown(theme, view, size, page, closeView, race),
        unhanded.catch((err) => {
          race.lost = true;
          throw err;
        }),
      ]);
    }

    /** The handed page drawing `view`, checked, and its shots. */
    async function shown(theme, view, size, page, close, race) {
      if (view === "living-slideshow") await serveSlide(page);
      await page.goto(at("/screen/"));
      if (view === "archived") await page.waitForSelector(".lanstage-frame--archived");
      else await layout(page, size);
      // A showcase pauses Right now (#447), the pool moves it (#977), a takeover hides it (#983).
      if (/^dashboard(?!-showcase$|-claim-full$)/.test(view) && !(view in POOL_DRAWN))
        await statsApart(page);
      if (view === "dashboard" || view === "dashboard-chat") await graphsScaled(page);
      if (/^dashboard(-coming-hours(-short)?)?$/.test(view)) await heroInItsBox(page);
      // #443's views draw what they are named for before the shot.
      const drawn = NEW_VIEWS[view] ?? EXTRA_DRAWN[view] ?? POOL_DRAWN[view];
      if (drawn !== undefined) await page.waitForSelector(drawn, { timeout: 30_000 });
      // A showcase's checks measure its hero once the claim has faded in and its fonts are in.
      const showcase = view.includes("showcase");
      if (!showcase) await (CLEAR_CHECKS[view] ?? FILL_CHECKS[view])?.(page);
      let settled = settle;
      if (view === "rail-empty") await railShowsIdle(page);
      else if (view === "dashboard-showcase") {
        await stripNamesCountdown(page);
        // Level-up draws its own ticker template: no built-in line there to crawl.
        await tickerFitted(page, theme !== "level-up");
      } else if (view === "ambient-takeover") await emergencyIsRed(page, "_full");
      else if (view === "claim-hero-emergency") await emergencyIsRed(page, "hero");
      else if (view === "stage-surge")
        return await surgeStrip(page, theme, view, size, close, race);
      else if (view.startsWith("living-")) {
        await settle(page);
        await livingStrip(page, view, (f) => shot(`${nameOf(theme, view, size)}-${f}`, page));
        return await close();
      } else if (view.startsWith("director-") || view === "choreographer") {
        await settle(page);
        await directorStrip(page, view, (f) => shot(`${nameOf(theme, view, size)}-${f}`, page));
        return await close();
      } else if (view.startsWith("stage-") || view === "pulse-hero-art") {
        // The kind and phase tints fade in over the stage's longest fade.
        await page.waitForSelector(".lanstage-stage--phase-peak");
        await page.waitForTimeout(STAGE_FADE_MS + 200);
      } else if (view.startsWith("motion-")) {
        await motionStrip(page, (f) => playing(`${nameOf(theme, view, size)}-${f}`, page));
        return await close();
      } else if (ANNOUNCE_VIEWS.some((v) => v.view === view)) {
        settled = (p) =>
          annSettled(
            p,
            ANNOUNCE_VIEWS.find((v) => v.view === view),
          );
      } else if (![...RAIL_FREE, ...RAIL_HELD].includes(view)) settled = railSettled;
      await settled(page);
      if (showcase) await CLEAR_CHECKS[view]?.(page);
      await EXTRA_CHECKS[view]?.(page, theme);
      await playing(nameOf(theme, view, size), page);
      await close();
    }
  } catch (err) {
    threw = true;
    throw err;
  } finally {
    await cleanUp([...devices.map((device) => () => demo.revoke(device.id)), ...back], threw);
  }
}
