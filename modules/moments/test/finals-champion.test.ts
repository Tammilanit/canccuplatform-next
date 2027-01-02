/**
 * The Finals champions on the whole screen (#1724; contracts/moments.md, Built-in rules): the rule
 * `finals_champion` turns `bot.finals.champions` into one full-screen moment for the Finals tab's
 * minutes, which waits up to 30 minutes for a higher full screen, comes after quiet hours while
 * still true, and ends at once when a result is undone. One test per acceptance criterion.
 */
import { afterEach, expect, it } from "vitest";
import { DATABASE_URL } from "./helpers.js";
import { appWorld } from "./app.js";
import { FINISHED, READ, REGISTER, finalsWorld, news } from "./finals-kit.js";
import type { FinalsWorld } from "./finals-kit.js";

const run = DATABASE_URL ? it : it.skip;
const T = "2027-01-08T18:00:00Z";
const plus = (minutes: number) => new Date(Date.parse(T) + minutes * 60_000).toISOString();

let fw: FinalsWorld | undefined;
afterEach(async () => {
  await fw?.pool.end();
  fw = undefined;
});
const started = (f: FinalsWorld) =>
  f.overrides().filter((o) => o.type === "moments.override.started" && o.template === "finals_champion"); // prettier-ignore
const champion = async (f: FinalsWorld) =>
  (await f.running()).filter((m) => m.rule_id === "finals_champion");
const minutes = (n: number) => ({ ...FINISHED, screens: { ...FINISHED.screens, champions_minutes: n } }); // prettier-ignore
/** Seconds the champions were on the screen. */
const aired = (f: FinalsWorld) => [...f.onAir.values()].reduce((a, b) => a + b, 0);

it.each([1, 3, 60])("the whole screen for the Finals tab's %i minutes", async (n) => {
  if (!DATABASE_URL) return;
  fw = await finalsWorld(T);
  fw.read = minutes(n);
  await fw.deliver(news.champions(T));
  const [o] = started(fw);
  // The tournament's champion's chain without its rail: a moment never steps down from it.
  expect(o).toMatchObject({ template: "finals_champion", regions: ["full", "hero"], content: { news: "champions", season: "4" } }); // prettier-ignore
  expect((Date.parse(o?.expires_at as string) - Date.parse(o?.starts_at as string)) / 1000).toBe(n * 60); // prettier-ignore
  // Its drain bar spans the whole hold.
  const drain = (o?.content as { drain: { at: string; end: string } }).drain;
  expect((Date.parse(drain.end) - Date.parse(drain.at)) / 1000).toBe(n * 60);
  await fw.later(n * 60 - 10);
  expect((await champion(fw))[0]?.end_reason).toBeNull();
  await fw.later(n <= 10 ? 20 : 60);
  expect((await champion(fw))[0]?.end_reason).toBe("expired");
});

run("the champions end the final's result card and take the screen at once", async () => {
  fw = await finalsWorld(T);
  await fw.deliver(news.decided(T, "f1", 4));
  fw.read = FINISHED;
  await fw.deliver(news.champions(T));
  const all = await fw.running();
  const result = all.find((m) => m.rule_id === "finals_decided");
  const champ = all.find((m) => m.rule_id === "finals_champion");
  expect(result).toMatchObject({ rule_id: "finals_decided", end_reason: "preempted" });
  expect(champ).toMatchObject({ rule_id: "finals_champion", end_reason: null });
  expect(started(fw)[0]?.effect).not.toBeNull(); // the cue's picture: tournament.post
});

run("a change on the Finals tab while it runs takes effect at once", async () => {
  fw = await finalsWorld(T);
  fw.read = minutes(3);
  await fw.deliver(news.champions(T));
  await fw.later(60);
  fw.read = minutes(1);
  await fw.later(10);
  expect((await champion(fw))[0]?.end_reason).toBe("expired");
  expect(aired(fw)).toBeLessThanOrEqual(70);

  await fw.pool.end();
  fw = await finalsWorld(T);
  fw.read = minutes(3);
  await fw.deliver(news.champions(T));
  await fw.later(60);
  fw.read = minutes(10);
  await fw.later(10);
  const changed = fw
    .overrides()
    .filter((o) => o.type === "moments.override.changed")
    .at(-1);
  // Nine minutes left: ten on the bar, a tenth of it drained.
  const drain = (changed?.content as { drain: { at: string; end: string } }).drain;
  expect((Date.parse(drain.end) - Date.parse(drain.at)) / 1000).toBe(600);
  await fw.later(500);
  expect((await champion(fw))[0]?.end_reason).toBeNull();
  await fw.later(60);
  expect((await champion(fw))[0]?.end_reason).toBe("expired");
  expect(aired(fw)).toBeGreaterThanOrEqual(590);
});

it.each([
  [29, true],
  [31, false],
])(
  "behind the tournament's own champion for %i minutes: its whole time after (%s)",
  async (wait, shows) => {
    if (!DATABASE_URL) return;
    fw = await finalsWorld(T);
    fw.read = FINISHED;
    fw.hide = true;
    await fw.deliver(news.champions(T));
    await fw.later(wait * 60);
    fw.hide = false;
    await fw.later(200);
    const [m] = await champion(fw);
    if (shows) {
      expect(m?.end_reason).toBe("expired");
      expect(aired(fw)).toBeGreaterThanOrEqual(180);
    } else {
      // Past 30 minutes unseen: only the small box has it.
      expect(m?.end_reason).toBe("stale");
      expect(aired(fw)).toBe(0);
    }
  },
  60_000,
);

it.each([
  [29, true],
  [31, false],
])(
  "the event's own tournament window ends after %i minutes: the whole screen after (%s)",
  async (wait, shows) => {
    if (!DATABASE_URL) return;
    fw = await finalsWorld(T);
    fw.read = FINISHED;
    await fw.item("tournament", plus(-10), plus(wait));
    await fw.deliver(news.champions(T));
    expect(started(fw)).toHaveLength(0);
    await fw.until(plus(wait + 5));
    expect(started(fw)).toHaveLength(shows ? 1 : 0);
    if (shows) expect(aired(fw)).toBeGreaterThanOrEqual(180);
  },
  60_000,
);

run(
  "decided in quiet hours: the whole screen when they end",
  async () => {
    fw = await finalsWorld("2027-01-09T03:00:00Z");
    fw.read = FINISHED;
    await fw.item("quiet_hours", "2027-01-09T01:00:00Z", "2027-01-09T08:00:00Z");
    await fw.deliver(news.champions("2027-01-09T03:00:00Z"));
    fw.at("2027-01-09T07:58:00Z");
    await fw.later(60);
    expect(started(fw)).toHaveLength(0);
    await fw.later(120);
    const [o] = started(fw);
    expect(o).toBeDefined();
    expect((Date.parse(o?.expires_at as string) - Date.parse(o?.starts_at as string)) / 1000).toBe(180); // prettier-ignore
    await fw.later(240);
    expect((await champion(fw))[0]?.end_reason).toBe("expired");
    expect(aired(fw)).toBeGreaterThanOrEqual(180);
  },
  60_000,
);

run(
  "decided in quiet hours, a new season opened before they end: no whole screen",
  async () => {
    fw = await finalsWorld("2027-01-09T03:00:00Z");
    fw.read = FINISHED;
    await fw.item("quiet_hours", "2027-01-09T01:00:00Z", "2027-01-09T08:00:00Z");
    await fw.deliver(news.champions("2027-01-09T03:00:00Z"));
    fw.at("2027-01-09T06:00:00Z");
    await fw.later(60);
    fw.read = { ...REGISTER, season: { id: "5", state: "register" } };
    fw.at("2027-01-09T07:59:00Z");
    await fw.later(30 * 60);
    expect(started(fw)).toHaveLength(0);
  },
  60_000,
);

run(
  "decided in quiet hours that end 12 hours later or more: no whole screen",
  async () => {
    fw = await finalsWorld("2027-01-09T03:00:00Z");
    fw.read = FINISHED;
    await fw.item("quiet_hours", "2027-01-09T01:00:00Z", "2027-01-09T15:30:00Z");
    await fw.deliver(news.champions("2027-01-09T03:00:00Z"));
    fw.at("2027-01-09T15:29:00Z");
    await fw.later(60 * 30);
    expect(started(fw)).toHaveLength(0);
  },
  60_000,
);

run(
  "one waiting when quiet hours begin comes after them",
  async () => {
    fw = await finalsWorld(T);
    fw.read = FINISHED;
    fw.hide = true;
    await fw.deliver(news.champions(T));
    await fw.item("quiet_hours", plus(5), plus(65));
    await fw.later(10 * 60);
    fw.hide = false;
    await fw.until(plus(64));
    expect(aired(fw)).toBe(0);
    await fw.until(plus(70));
    expect(started(fw)).toHaveLength(2);
    expect(aired(fw)).toBeGreaterThanOrEqual(180);
  },
  60_000,
);

run("a result undone ends it at once on air; the corrected champions get their own", async () => {
  fw = await finalsWorld(T);
  fw.read = FINISHED;
  await fw.deliver(news.champions(T));
  await fw.later(60);
  fw.read = READ;
  await fw.deliver(news.undone(plus(1), "f1", 4));
  expect((await champion(fw))[0]?.end_reason).toBe("source_ended");
  fw.read = FINISHED;
  await fw.deliver(news.champions(plus(3)));
  await fw.later(10);
  const all = await champion(fw);
  expect(all).toHaveLength(2);
  expect(all[1]?.end_reason).toBeNull();
});

run(
  "a result undone while it waits after quiet hours: it never comes",
  async () => {
    fw = await finalsWorld("2027-01-09T03:00:00Z");
    fw.read = FINISHED;
    await fw.item("quiet_hours", "2027-01-09T01:00:00Z", "2027-01-09T08:00:00Z");
    await fw.deliver(news.champions("2027-01-09T03:00:00Z"));
    fw.read = READ;
    await fw.deliver(news.undone("2027-01-09T04:00:00Z", "f1", 4));
    fw.at("2027-01-09T07:59:00Z");
    await fw.later(30 * 60);
    expect(started(fw)).toHaveLength(0);
  },
  60_000,
);

run("a restart in the middle: the rest of its time, not more", async () => {
  fw = await finalsWorld(T);
  fw.read = FINISHED;
  await fw.deliver(news.champions(T));
  await fw.later(90);
  fw.w.restart();
  await fw.later(80);
  expect((await champion(fw))[0]?.end_reason).toBeNull();
  await fw.later(20);
  expect((await champion(fw))[0]?.end_reason).toBe("expired");
  expect(started(fw)).toHaveLength(1);
});

run(
  "a restart while it waits for quiet hours to end: it still comes",
  async () => {
    fw = await finalsWorld("2027-01-09T03:00:00Z");
    fw.read = FINISHED;
    await fw.item("quiet_hours", "2027-01-09T01:00:00Z", "2027-01-09T08:00:00Z");
    await fw.deliver(news.champions("2027-01-09T03:00:00Z"));
    fw.at("2027-01-09T05:00:00Z");
    await fw.later(60);
    fw.w.restart();
    fw.at("2027-01-09T07:59:00Z");
    await fw.later(11 * 60);
    expect(started(fw)).toHaveLength(1);
  },
  60_000,
);

run(
  "a restart while it waits behind a higher full screen: still up to 30 minutes",
  async () => {
    fw = await finalsWorld(T);
    fw.read = FINISHED;
    fw.hide = true;
    await fw.deliver(news.champions(T));
    await fw.later(10 * 60);
    fw.w.restart();
    await fw.later(25 * 60);
    expect((await champion(fw))[0]?.end_reason).toBe("stale");
  },
  60_000,
);

run("the crew end it early from On air, as any rule's moment (End in zone)", async () => {
  fw = await finalsWorld(T);
  fw.read = FINISHED;
  await fw.deliver(news.champions(T));
  await fw.later(30);
  const [m] = await champion(fw);
  const aw = await appWorld(fw.pool);
  aw.now = fw.w.now;
  const r = await aw.call("crew", "POST", `/api/moments/moments/${String(m?.id)}/end`, { zone_key: "main" }); // prettier-ignore
  expect(r.statusCode).toBe(200);
  expect((await champion(fw))[0]?.end_reason).toBe("cleared");
  await aw.app.close();
});
