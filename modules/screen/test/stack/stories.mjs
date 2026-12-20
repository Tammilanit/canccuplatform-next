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
 * end. A run of the Theme studio without the screens holds them too (storiesHeld). A run stopped by Ctrl-C or a timeout's signal puts them back too: the next run on a kept
 * stack would find none on and leave them off.
 */
export async function holdStoriesOff(demo, fail) {
  let back = await storiesOff(demo);
  const release = async () => {
    const now = back;
    back = async () => undefined;
    await now().catch((err) => fail(`stories back on: ${String(err).split("\n")[0]}`));
  };
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => void release().finally(() => process.exit(130)));
  return release;
}

/**
 * Whether a run's groups (`want`, the driver's) hold the stories off: the screens, and the Theme
 * studio also in a run without them (the Screen studio turns them off itself, studio-shots.mjs).
 * The fixture's delayed semis start an hour and a quarter into a run, so Moments' own clock fires
 * Starting soon on the main hall from an hour in, whose cue moves the hero's box under the Theme
 * studio's checks (#1344).
 */
export const storiesHeld = (want) => ["screens", "theming"].some(want);

/** The round the story `key`'s run from `source` has among Moments' running moments (`body`). */
export const roundOf = (body, key, source) =>
  body?.moments?.find((m) => m.rule_id === `story:${key}` && m.source?.ref === source);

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
