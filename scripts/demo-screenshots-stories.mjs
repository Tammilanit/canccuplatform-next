// Studio → Moments → Storyboards shots of scripts/demo-screenshots.mjs (group `moments`; step 4
// storyboards mockups 18, 20, 21 and 22, #114 and #602), on the screens' fixture: the preset
// picker and the builder of Starting soon with its preview drawn in the real player, on a desk and
// a phone; each of the 23 presets test-fired as one round on the main hall (silent) and shot at
// its message step (O3), with a run-of-show item of the fixture where it has an item trigger;
// Premiere on the demo event (a "premiere" item, the demo film uploaded to Screen) with its
// builder and its three steps on the main hall; and On air on a phone with Doors open's loop live
// (Stop loop). Every run is stopped, and every item, file, screen and Premiere's settings made
// here are undone afterwards. The hero rule (#625, docs/briefs/step-4-polish sheets 07–10): every
// screen shot here is judged by the screens' readability check, and four rounds are shot step by
// step on one open page (S1 Starting soon with its finale, S2 Midnight on the main hall and the
// portrait entrance, R17 Doors open), at 1080p and 4K, with a crew photo spotlight.
// The page lists and what each shot waits for: demo-screenshots-stories-pages.mjs; what the run adds
// to the demo event and undoes: demo-screenshots-stories-fixture.mjs.
import { SESSION } from "../modules/screen/test/stack/client.mjs";
import { clearAir, image, moments, placed } from "./demo-screenshots-moments.mjs";
import { firstLine } from "./demo-screenshots-shot.mjs";
import { placeStories } from "./demo-screenshots-fire-inputs.mjs";
import { airedRound, roundOf } from "../modules/screen/test/stack/stories.mjs";
import {
  chooserOpen,
  FIRE_PAGES,
  INPUT_PAGES,
  LIVE_PAGES,
  PHOTO_PAGES,
  PREMIERE_PAGES,
  PRESET_PAGES,
  PRESET_SHOTS,
  SEQUENCES,
  STORY_PAGES,
} from "./demo-screenshots-stories-pages.mjs";
import { itemsFor, made, resetPremiere, setUpPremiere } from "./demo-screenshots-stories-fixture.mjs";

async function testFire(key, item = null, zone = "main") {
  const body = {
    test: { zone, sound: false },
    ...(item ? { item_id: item.id } : {}),
  };
  for (let tries = 0; ; tries++) {
    const r = await moments(
      "POST",
      `/api/moments/storyboards/${key}/take`,
      body,
    );
    if (r.status === 201) return r.body.id;
    if (tries >= 20 || !(r.status === 400 && item))
      throw new Error(
        `test-fire ${key}: HTTP ${r.status} ${JSON.stringify(r.body)}`,
      );
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** Starting soon fired from On air's chooser; the page Fire answered with, and its notice. */
async function fireFromPage(page) {
  await chooserOpen(page);
  await Promise.all([
    page.waitForURL(/[?&](done|error)=/),
    page.getByRole("button", { name: /Fire Starting soon/ }).click(),
  ]);
  const url = new URL(page.url());
  const error = url.searchParams.get("error");
  if (error !== null) throw new Error(`Fire: ${error}`);
  await page.waitForTimeout(500);
  return `${url.pathname}${url.search}`;
}

/** The live runs fired by hand, not by a test, so the shots' cleanup stops them. */
async function liveRuns() {
  const r = await moments("GET", "/api/moments/storyboards");
  return (r.body?.runs ?? [])
    .filter((x) => x.status === "live" && !x.test)
    .map((x) => x.id);
}

async function stop(run) {
  await moments("POST", `/api/moments/storyboards/runs/${run}/stop`, {});
}

/** The round of `run`, once Screen has placed it on the main hall: never another story's. */
async function roundPlaced(key, run) {
  const runs = (await moments("GET", "/api/moments/storyboards")).body?.runs;
  const source = runs?.find((x) => x.id === run)?.source;
  const r = await moments("GET", "/api/moments/moments");
  const m = roundOf(r.body, key, source);
  if (m === undefined) throw new Error(`${key}: its round is not on air`);
  await placed(m.id, ["main"]);
}

/** `key` test-fired on main's freed hero, its round on air: the run, also kept in `runs`. */
function presetOnAir(key, item, runs) {
  return airedRound({
    moments,
    clear: clearAir,
    fire: async () => {
      const run = await testFire(key, item());
      runs.push(run);
      return run;
    },
    onAir: (run) => roundPlaced(key, run),
    stop,
  });
}

/** A round test-fired on a page already drawing the zone, then shot step by step. */
async function sequenceShots(sequence, itemOf, add, runs) {
  for (const [name, zone, viewport, key, pick, frames] of SEQUENCES) {
    let run = null;
    const steps = frames.map(([suffix, ready]) => [
      suffix,
      suffix.endsWith("finale")
        ? async (page) => {
            await stop(run);
            // Made only now: its own start may fire the story too, which shows the same finale.
            const started = await add.item(
              "Demo Cup, final",
              "tournament",
              -1,
              60,
              "Stage",
            );
            const fired = await fireByHand(key, started);
            if (fired !== null) runs.push(fired);
            await ready(page);
            // The run that showed it, the one fired here or the item's own: none outlasts its frame.
            for (const live of await liveRuns()) await stop(live);
          }
        : ready,
    ]);
    await sequence(
      name,
      `/screen/zones/${zone}${viewport.height > viewport.width ? "?orientation=portrait" : ""}`,
      viewport,
      SESSION,
      async () => {
        // Each round starts with nothing live on the zone: Moments' own clock may have fired a
        // story for an item made here that has started (Starting soon for the final, made before
        // these rounds), whose run would hold the hero and keep this round's frames waiting.
        for (const live of await liveRuns()) await stop(live);
        run = await testFire(key, itemOf(pick), zone);
        runs.push(run);
      },
      steps,
    );
    if (run !== null) await stop(run);
  }
}

/**
 * The story fired by hand on `item`, asked again until Moments knows the new item; null when the
 * item's own start fired it first (the run that owns it shows the same finale).
 */
async function fireByHand(key, item) {
  for (let tries = 0; ; tries++) {
    const r = await moments("POST", `/api/moments/storyboards/${key}/take`, {
      item_id: item.id,
    });
    if (r.status === 201) return r.body.id;
    if (r.status === 409) return null;
    if (tries >= 20 || r.status !== 400)
      throw new Error(
        `firing ${key}: HTTP ${r.status} ${JSON.stringify(r.body)}`,
      );
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** The crew photo spotlight: an image uploaded, shown on the main hall, then ended. */
async function photoShots(demo, shot) {
  const photo = await image(demo);
  let id = null;
  try {
    const r = await moments("POST", "/api/moments/spotlight", {
      show: "photo",
      photo_url: photo.url,
      caption: "Pizza is here",
      zones: ["main"],
    });
    if (r.status !== 201 && r.status !== 200)
      throw new Error(
        `the photo spotlight: HTTP ${r.status} ${JSON.stringify(r.body)}`,
      );
    id = r.body.id;
    await placed(id, ["main"]);
    for (const [name, path, viewport, o] of PHOTO_PAGES)
      await shot(name, path, viewport, SESSION, o);
  } finally {
    if (id !== null)
      await moments("POST", `/api/moments/moments/${id}/end`, {});
    await demo.call("DELETE", `/api/screen/assets/${photo.id}`);
  }
}

export async function storiesShots({ demo, shot, sequence, fail }) {
  const runs = [];
  const add = made(demo);
  let screenOn = null;
  try {
    // Each round waits for main's hero: nothing an earlier group left may hold it (#845).
    await clearAir();
    const paired = await demo.pair("Storyboard shots main", "main");
    const sse = demo.stream(paired.cookie);
    screenOn = { paired, sse };
    await sse.opened;
    // Far enough ahead that no scene of quiet hours starts while the shots run.
    const quiet = await add.item(
      "Quiet hours",
      "quiet_hours",
      12 * 60,
      360,
      null,
    );
    const premiere = await setUpPremiere(demo, add);
    const itemOf = await itemsFor(demo, quiet);
    for (const [i, [key, , pick]] of PRESET_SHOTS.entries()) {
      const run = await presetOnAir(key, () => itemOf(pick), runs);
      const [name, path, viewport, o] = PRESET_PAGES[i];
      await shot(name, path, viewport, SESSION, o);
      await stop(run);
    }
    // After the test-fires, which wait until Moments knows the items made here.
    for (const [name, path, viewport, o] of STORY_PAGES)
      await shot(name, path, viewport, SESSION, o);
    const [builder, ...steps] = PREMIERE_PAGES;
    await shot(builder[0], builder[1], builder[2], SESSION, builder[3]);
    const film = await presetOnAir("premiere", () => premiere, runs);
    for (const [name, path, viewport, o] of steps)
      await shot(name, path, viewport, SESSION, o);
    await stop(film);
    // Started a minute ago: Starting soon fired by hand on it plays its finale at once.
    const started = await add.item(
      "Demo Cup, final",
      "tournament",
      -1,
      60,
      "Stage",
    );
    await sequenceShots(sequence, itemOf, add, runs);
    await photoShots(demo, shot);
    const [before, beforePhone, fired, firedPhone] = FIRE_PAGES;
    for (const [name, path, viewport, o] of [before, beforePhone])
      await shot(name, path, viewport, SESSION, o);
    await placeStories(true);
    for (const [name, path, viewport, o] of INPUT_PAGES)
      await shot(name, path, viewport, SESSION, o);
    await placeStories(false);
    // The `started` item above is already running, so Moments' own clock may have fired Starting
    // soon for it by now (a race with the shots' pace, not a fixed order). Fire from the page then
    // refuses with "it already runs for this source"; end such a run so the page's Fire is the one.
    for (const run of await liveRuns()) await stop(run);
    let answered = null;
    await shot(fired[0], fired[1], fired[2], SESSION, {
      ready: async (page) => {
        answered = await fireFromPage(page);
      },
    });
    if (answered !== null)
      await shot(
        firedPhone[0],
        answered,
        firedPhone[2],
        SESSION,
        firedPhone[3],
      );
    runs.push(...(await liveRuns()));
    // A live loop for On air: Doors open fired by hand would need its item; a test round shows the same card.
    runs.push(await testFire("doors_open"));
    for (const [name, path, viewport, o] of LIVE_PAGES)
      await shot(name, path, viewport, SESSION, o);
  } catch (err) {
    fail(`storyboards: ${firstLine(err)}`);
  } finally {
    try {
      for (const run of runs) await stop(run);
      await placeStories(false);
      await resetPremiere();
      await add.undo();
      if (screenOn !== null) {
        screenOn.sse.close();
        await demo.revoke(screenOn.paired.id);
      }
    } catch (err) {
      fail(`storyboards cleanup: ${firstLine(err)}`);
    }
  }
}
