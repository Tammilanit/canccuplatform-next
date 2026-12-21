// The event's storyboards off while the screens are shot (screens.mjs, #813). The screens' views
// are the Pulse and its frames as mockups 02–05 draw them, not Moments' stories: a preset's round
// in the main hall's hero is a title card or a sting, which the hero's checks hold to the Pulse's
// rules. When a run starts in the hour after midnight, day.mjs squeezes the day so the fixture's
// Dinner starts minutes before, and Meal is served plays a round then and 5 and 10 minutes later.
// The midnight preset plays at midnight too. Turning a story off also ends its live run (Moments'
// runner), so none is left on air. The storyboards' own screen shots are the `moments` group's,
// which frees the main hall's hero before each preset it test-fires (airForRound).
import { expect } from "./client.mjs";

const PATH = "/api/moments/storyboards";

const read = async (demo) => expect(await demo.call("GET", PATH), 200, "the storyboards").body;

/** Saves `doc`'s stories, each on as `enabled` says, against the revision it was read at. */
async function put(demo, doc, enabled, what) {
  const stories = doc.stories.map((s) => ({ ...s, enabled: enabled(s) }));
  expect(await demo.call("PUT", PATH, { body: { stories, revision: doc.revision } }), 200, what);
}

/** Turns every story off; answers what turns the ones that were on back on. */
export async function storiesOff(demo) {
  const doc = await read(demo);
  const on = new Set(doc.stories.filter((s) => s.enabled).map((s) => s.key));
  if (on.size === 0) return async () => undefined;
  await put(demo, doc, () => false, "turning the storyboards off");
  return async () =>
    put(
      demo,
      await read(demo),
      (s) => s.enabled || on.has(s.key),
      "turning the storyboards back on",
    );
}

/**
 * The stories off from the screens until `release` (the driver, scripts/demo-screenshots.mjs):
 * through the groups that follow them in one run (theming, the Screen studio), where a story due
 * meanwhile would take the hero of their shots, and back on before the moments group or at the
 * end. A run of the Theme studio without the screens holds them too (storiesHeld), and the Screen
 * studio holds them itself (studio-shots.mjs). A run stopped by Ctrl-C or a timeout's signal puts
 * them back too: the next run on a kept stack would find none on and leave them off. It exits
 * with the signal's own code, and `release` takes its listeners away again.
 *
 * A hold taken while one is active (the Screen studio's inside the driver's) joins it: only the
 * last release puts them back, and one set of listeners exits only after that put back. Two
 * holds' listeners would race, and the inner one's (nothing to put back) exited before the
 * outer one's PUT went out, leaving every story off (#1425).
 */
export async function holdStoriesOff(demo, fail) {
  if (held) return held.join();
  held = await sharedHold(demo, fail);
  return held.join();
}

/** The active hold, shared by every holder until the last lets go (holdStoriesOff). */
let held = null;

async function sharedHold(demo, fail) {
  let back = await storiesOff(demo);
  let holders = 0;
  const stops = Object.entries(SIGNAL_EXITS).map(([signal, code]) => [
    signal,
    () => void putBack().finally(() => process.exit(code)),
  ]);
  const putBack = async () => {
    for (const [signal, stop] of stops) process.removeListener(signal, stop);
    if (held === hold) held = null;
    const now = back;
    back = async () => undefined;
    await now().catch((err) => fail(`stories back on: ${String(err).split("\n")[0]}`));
  };
  const hold = {
    join() {
      holders += 1;
      let released = false;
      return async () => {
        if (released) return;
        released = true;
        holders -= 1;
        if (holders === 0) await putBack();
      };
    },
  };
  for (const [signal, stop] of stops) process.once(signal, stop);
  return hold;
}

/** 128 + the signal's number, as a shell reports a run the signal stopped. */
const SIGNAL_EXITS = { SIGINT: 130, SIGTERM: 143 };

/**
 * Whether a run's groups (`want`, the driver's) hold the stories off: the screens, and the Theme
 * studio also in a run without them (the Screen studio turns them off itself, studio-shots.mjs).
 * The fixture's delayed semis start an hour and a quarter into a run, so Moments' own clock fires
 * Starting soon on the main hall from an hour in, whose cue moves the hero's box under the Theme
 * studio's checks (#1344).
 */
export const storiesHeld = (want) => ["screens", "theming"].some(want);

/**
 * The round the story `key`'s test run from `source` has among Moments' running moments (`body`).
 * A test-fire with an item has the source the clock's run of that item has (`item:<id>`); the test
 * round is the crew's, the clock's the rule's (Moments' round origin), so the clock's never stands
 * in for it.
 */
export const roundOf = (body, key, source) =>
  body?.moments?.find(
    (m) => m.rule_id === `story:${key}` && m.source?.ref === source && m.origin === "crew",
  );

/**
 * Main's hero free before a preset is test-fired (the moments group's stories): a round of a run
 * the stack's clock fired holds it, and a test round behind it waits. Moments ends a test run once
 * its round waited past its own time, so the shots' stop answers 409 while the round still plays
 * late, and every preset after it waits too (#1344). So each live run that is no test stops, then
 * `clear` ends what is still on air. `moments` is the shots' call to Moments.
 */
export async function airForRound(moments, clear) {
  const { body } = await moments("GET", PATH);
  for (const run of body?.runs ?? [])
    if (run.status === "live" && !run.test)
      await moments("POST", `${PATH}/runs/${run.id}/stop`, {});
  await clear();
}

/**
 * A preset's test run `fire`d on main's hero freed by `airForRound`, once its round is on air
 * (`onAir`): the run's id. A clock run that first fires between the freeing and the round's place
 * queues the round behind it, so a wait that runs out stops the run and fires once more on a hero
 * freed again; a second wait that runs out fails the shot.
 */
export async function airedRound({ moments, clear, fire, onAir, stop }) {
  for (let tries = 0; ; tries++) {
    await airForRound(moments, clear);
    const run = await fire();
    try {
      await onAir(run);
      return run;
    } catch (err) {
      if (tries >= 1) throw err;
      await stop(run);
    }
  }
}
