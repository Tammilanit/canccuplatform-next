// The demo stack's event clock (#1577): the CI overlay (deploy/compose.ci.yml, tenant-two-seed)
// gives the demo event the first zone of its list where the stack starts at EVENT_HOUR, so no
// shot's item lands on another day and no run crosses the event's midnight, whatever the hour of
// the run. This checks it for run times every 30 minutes of a winter and a summer day in Helsinki,
// with the zone list and hour read from the overlay itself, and the guard the shots run first,
// which fails a run whose event has lost that zone (a load of the demo profile sets its own).
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aroundNow, offsetOf, placeDay } from "../modules/screen/test/stack/day.mjs";
import { CANCELLED_ITEM, MADE_ITEMS } from "./demo-screenshots-agenda.mjs";
import { ITEMS, MOVED_BY } from "./demo-screenshots-schedule.mjs";
import { GUARD_HOURS, hourIn, overlayClock, zoneProblem } from "./demo-screenshots-zone.mjs";

const MIN = 60_000;
/** From the stack's start to its last shot: the Weekly book's 85 minutes after the smoke. */
const RUN = 120;

const CLOCK = overlayClock(readFileSync(new URL("../deploy/compose.ci.yml", import.meta.url), "utf8")); // prettier-ignore
const { zones: ZONES, hour: EVENT_HOUR } = CLOCK;

const dayIn = (zone, at) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(at);

/** The zone the overlay's SQL picks for a stack started at `at`: the first at EVENT_HOUR there. */
const zoneAt = (at) => ZONES.find((zone) => hourIn(zone, at) === EVENT_HOUR);

/** Throws, naming the item, when a run started at `at` in `zone` has anything off its day. */
function checkRun(at, zone) {
  const day = dayIn(zone, at);
  const onDay = (what, ms) => {
    const found = dayIn(zone, ms);
    if (found !== day) throw new Error(`${what} is on ${found}, the run's day is ${day} (${zone})`);
  };
  onDay("the run's last shot", at + RUN * MIN);
  // The fixture's day as the shots' first pass seeds it: never squeezed toward a midnight, or
  // its coming items have started before the shots look for them.
  const placed = placeDay(at, zone);
  aroundNow(at).forEach((own, n) => {
    const { title, starts_at, ends_at, delay } = placed[n];
    assert.deepEqual([title, starts_at, ends_at], [own.title, own.starts_at, own.ends_at], `the fixture's ${title} squeezed (${zone})`); // prettier-ignore
    onDay(`the fixture's ${title}`, Date.parse(starts_at));
    onDay(`the fixture's ${title}, delayed`, Date.parse(ends_at) + delay * MIN);
  });
  // The items a shot adds, from now when it runs: at the stack's start or at its last shot.
  const added = [
    ...ITEMS.map(([title, , from, minutes]) => [`schedule's ${title}`, from, minutes + MOVED_BY]),
    ...[...MADE_ITEMS, CANCELLED_ITEM].map(([title, , from, minutes]) => [`agenda's ${title}`, from, minutes]), // prettier-ignore
  ];
  for (const shotAt of [at, at + RUN * MIN]) {
    for (const [what, from, minutes] of added) {
      onDay(`${what}'s start`, shotAt + from * MIN);
      onDay(`${what}'s end`, shotAt + (from + minutes) * MIN);
    }
  }
}

/** Every 30 minutes of the day `date` (YYYY-MM-DD) in Helsinki, the zone the demo event had. */
function runTimes(date) {
  const noon = Date.parse(`${date}T12:00:00Z`);
  const midnight = Date.parse(`${date}T00:00:00Z`) - offsetOf("Europe/Helsinki", noon);
  return Array.from({ length: 48 }, (_, n) => midnight + n * 30 * MIN);
}
const hhmm = (at) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Helsinki", dateStyle: "short", timeStyle: "short" }).format(at); // prettier-ignore

test("the overlay names its zones and the event's hour", () => {
  assert.ok(ZONES.length >= 24, `zones read from deploy/compose.ci.yml: ${ZONES.join(", ")}`);
  assert.ok(EVENT_HOUR >= 0 && EVENT_HOUR < 24, `the event's hour: ${String(EVENT_HOUR)}`);
});

for (const date of ["2026-01-15", "2026-07-15"]) {
  test(`a run at any half hour of ${date} in Helsinki keeps every shot's items on the event's day`, () => {
    for (const at of runTimes(date)) {
      const zone = zoneAt(at);
      assert.ok(zone, `no zone of the overlay is at ${String(EVENT_HOUR)}:00 for a run at ${hhmm(at)}`); // prettier-ignore
      assert.doesNotThrow(() => checkRun(at, zone), `a run at ${hhmm(at)} Helsinki`);
    }
  });
}

test("the check fails a run near midnight in the event's old fixed zone, and passes one at 14:00", () => {
  const [at0000] = runTimes("2026-12-24");
  assert.throws(() => checkRun(at0000 - 30 * MIN, "Europe/Helsinki"), /run's day|squeezed/);
  assert.throws(() => checkRun(at0000 + 15 * MIN, "Europe/Helsinki"), /run's day|squeezed/);
  checkRun(at0000 + 14 * 60 * MIN, "Europe/Helsinki");
});

test("the shots' guard passes the overlay's pick and fails an event that lost it", () => {
  for (const at of runTimes("2026-12-24")) {
    const zone = zoneAt(at);
    // The list's zones are whole hours off UTC, so the event's EVENT_HOUR:00 is a UTC full hour.
    const started = at - (at % (60 * MIN));
    assert.equal(zoneProblem(zone, at, CLOCK), null, `the pick at ${hhmm(at)}`);
    assert.equal(zoneProblem(zone, started + (GUARD_HOURS * 60 - 1) * MIN, CLOCK), null, `the pick, later at ${hhmm(at)}`); // prettier-ignore
    assert.match(zoneProblem(zone, started + GUARD_HOURS * 60 * MIN, CLOCK) ?? "", /fresh stack/, `a stale stack at ${hhmm(at)}`); // prettier-ignore
  }
  // The demo profile's own zone, as a load of it leaves the event: at 14:00 Helsinki too.
  const profile = readFileSync(new URL("../events/demo/profile.yaml", import.meta.url), "utf8");
  const own = profile.match(/^ {4}timezone: (\S+)$/m)?.[1];
  assert.equal(own, "Europe/Helsinki");
  const [midnight] = runTimes("2026-12-25");
  for (const at of [midnight + 120 * MIN, midnight + 14 * 60 * MIN]) {
    assert.match(zoneProblem(own, at, CLOCK) ?? "", /Europe\/Helsinki, at \d\d:\d\d there: not a zone/, `at ${hhmm(at)}`); // prettier-ignore
  }
});

test("a kept stack's seed leaves the zone it picked, which the modules hold (#1582)", () => {
  // tenant-two-seed runs on every `up`: on a kept stack it must not move the event to the zone of
  // the hour, which no module hears of (their cached event, Moments' own copy). It picks only
  // while the event has a zone outside the list, as the tenants seed or the demo profile left it.
  const yml = readFileSync(new URL("../deploy/compose.ci.yml", import.meta.url), "utf8");
  const seed = yml.slice(yml.indexOf("tenant-two-seed:"));
  const update = seed.match(/UPDATE tenants SET time_zone[\s\S]*?;/)?.[0] ?? "";
  assert.match(update, /WHERE id = 'demo' AND time_zone <> ALL \(SELECT zone FROM zones\)/);
  assert.match(seed, /WITH zones AS \(SELECT zone, n FROM unnest\(ARRAY\[/, "one list, read by the pick and the guard"); // prettier-ignore
});
