// The demo event's clock on the CI stack (#1577). deploy/compose.ci.yml's tenant-two-seed gives
// the demo event the first zone of its list where the stack starts at the overlay's hour, so the
// shots' items stay on the event's day whatever the hour of the run. Loading the demo profile sets
// the event's zone (contracts/admin.md), and the profile's is Europe/Helsinki. So the platform
// smoke imports it with the event's own zone (scripts/demo-stack-test-profile), and the pages
// group's start from the demo puts the zone back (demo-screenshots-profile.mjs). This guard runs
// before the first pass and fails the run when the zone was lost anyway, rather than letting a
// night run's shots fail one by one on another day.
// Usage: node demo-screenshots-zone.mjs --base BASE_URL   (a pass's other flags are ignored)
import { readFileSync } from "node:fs";
import { DEMO_HOST, SCREEN, event } from "../modules/screen/test/stack/client.mjs";

/** How long after the stack's start a run may still begin: CI's first pass follows within
 *  minutes; a stack scripts/shots-local.sh keeps serves a few hours of calls. */
export const GUARD_HOURS = 3;

/** The overlay's zone list and the event's hour, read from tenant-two-seed's SQL. */
export function overlayClock(text) {
  const seed = text.slice(text.indexOf("tenant-two-seed:"));
  const zones = [...(seed.match(/unnest\(ARRAY\[([^\]]*)\]/)?.[1] ?? "").matchAll(/'([^']+)'/g)].map((m) => m[1]); // prettier-ignore
  const hour = Number(seed.match(/extract\(hour FROM now\(\) AT TIME ZONE zone\) = (\d+)/)?.[1]);
  return { zones, hour };
}

export const hourIn = (zone, at) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(at)); // prettier-ignore

/** Why the event's `zone` at `at` is not the overlay's pick, or null when it is. */
export function zoneProblem(zone, at, { zones, hour }) {
  const there = new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeStyle: "short" }).format(at); // prettier-ignore
  const said = `the demo event runs in ${zone}, at ${there} there`;
  if (!zones.includes(zone)) return `${said}: not a zone of deploy/compose.ci.yml's list (a load of the demo profile set its own?)`; // prettier-ignore
  const since = (hourIn(zone, at) - hour + 24) % 24;
  if (since >= GUARD_HOURS) return `${said}: more than ${GUARD_HOURS} h after the stack's ${hour}:00 start (start a fresh stack)`; // prettier-ignore
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const at = process.argv.indexOf("--base");
  const base = new URL(at > 0 ? process.argv[at + 1] : "http://127.0.0.1");
  Object.assign(SCREEN, { host: base.hostname, port: Number(base.port || 80) });
  const clock = overlayClock(readFileSync(new URL("../deploy/compose.ci.yml", import.meta.url), "utf8")); // prettier-ignore
  const answer = await event(DEMO_HOST).call("GET", "/api/tenants/current");
  const zone = answer.body?.time_zone;
  const problem = answer.status === 200 ? zoneProblem(zone, Date.now(), clock) : `the event: HTTP ${answer.status}`; // prettier-ignore
  if (problem) {
    console.log(`FAIL the demo event's zone: ${problem}`);
    process.exit(1);
  }
  console.log(`ok   the demo event's zone: ${zone}, at ${hourIn(zone, Date.now())}:xx there`);
}
