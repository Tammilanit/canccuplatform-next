/**
 * The tournament's screen read, read only on catch-up (#1493, O2 and E12; contracts/screen.md,
 * Sources): measured at about 190 ms a read at a large event, it was read at every build of every
 * zone. Now a container reads it once per change: after a `tournament.*` event, once the answer's
 * own `changes_at` has passed, or once a minute; zones built at once share one read.
 */
import { describe, expect, it } from "vitest";
import { FeedLag } from "../src/compose/feed-lag.js";
import { TOURNEY_KEEP_MS, tourneyMoved, tourneyRead } from "../src/compose/sources-tourney.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");

function counted(answer: (n: number) => unknown = () => ({ phase: null, changes_at: null })) {
  const clock = { now: T0 };
  let reads = 0;
  const get = () => {
    reads += 1;
    return Promise.resolve(answer(reads));
  };
  const read = tourneyRead(get, new FeedLag(() => clock.now), () => clock.now);
  return { clock, read, reads: () => reads };
}

describe("the tournament's read", () => {
  it("is read once for zones built together, and kept while nothing moved", async () => {
    const t = counted();
    await Promise.all([t.read("t-burst"), t.read("t-burst"), t.read("t-burst")]);
    expect(t.reads()).toBe(1);
    t.clock.now += 30_000;
    await t.read("t-burst");
    expect(t.reads()).toBe(1);
  });

  it("is read again after a tournament event, also one heard while a read ran", async () => {
    const t = counted();
    await t.read("t-event");
    t.clock.now += 1000;
    tourneyMoved("t-event", t.clock.now);
    t.clock.now += 1000;
    await t.read("t-event");
    expect(t.reads()).toBe(2);
    await t.read("t-event");
    expect(t.reads()).toBe(2);
    // Heard at the instant the last read began: it may be missing from that answer.
    tourneyMoved("t-event", t.clock.now);
    await t.read("t-event");
    expect(t.reads()).toBe(3);
  });

  it("never joins a read that began before a tournament event: the build reads anew", async () => {
    const answers: ((v: unknown) => void)[] = [];
    let reads = 0;
    const get = () => {
      reads += 1;
      return new Promise<unknown>((resolve) => answers.push(resolve));
    };
    const clock = { now: T0 };
    const read = tourneyRead(get, new FeedLag(() => clock.now), () => clock.now);
    const before = read("t-join");
    clock.now += 100;
    tourneyMoved("t-join", clock.now);
    clock.now += 1;
    const after = read("t-join");
    expect(reads).toBe(2);
    // A third build after the event joins the read that began after it.
    void read("t-join");
    expect(reads).toBe(2);
    answers[1]?.({ phase: { kind: "lobby", n: 2 }, changes_at: null });
    answers[0]?.({ phase: { kind: "lobby", n: 1 }, changes_at: null });
    expect(await after).toMatchObject({ phase: { n: 2 } });
    expect(await before).toMatchObject({ phase: { n: 1 } });
    // The older answer, come last, never replaces the newer one.
    expect(await read("t-join")).toMatchObject({ phase: { n: 2 } });
    expect(reads).toBe(2);
  });

  it("is read again every few seconds in the phases that list who is there", async () => {
    for (const kind of ["lobby", "teams", "called"]) {
      const t = counted(() => ({ phase: { kind }, changes_at: null }));
      await t.read(`t-${kind}`);
      t.clock.now += 5_000;
      await t.read(`t-${kind}`);
      expect(t.reads()).toBe(2);
    }
    const live = counted(() => ({ phase: { kind: "live" }, changes_at: null }));
    await live.read("t-live");
    live.clock.now += 30_000;
    await live.read("t-live");
    expect(live.reads()).toBe(1);
  });

  it("is read again once its own changes_at has passed, and once a minute", async () => {
    const at = new Date(T0 + 20_000).toISOString();
    const t = counted(() => ({ phase: null, changes_at: at }));
    await t.read("t-time");
    t.clock.now = T0 + 19_000;
    await t.read("t-time");
    expect(t.reads()).toBe(1);
    t.clock.now = T0 + 20_000;
    await t.read("t-time");
    expect(t.reads()).toBe(2);
    const idle = counted();
    await idle.read("t-minute");
    idle.clock.now += 60_000;
    await idle.read("t-minute");
    expect(idle.reads()).toBe(2);
  });

  it("keeps the last good answer for a short time when a read fails, as before", async () => {
    const t = counted((n) => (n === 1 ? { phase: { kind: "lobby" }, changes_at: null } : null));
    const first = await t.read("t-fail");
    tourneyMoved("t-fail", t.clock.now);
    expect(await t.read("t-fail")).toEqual(first);
    t.clock.now += TOURNEY_KEEP_MS + 1;
    expect(await t.read("t-fail")).toBeNull();
    expect(t.reads()).toBe(3);
  });

  it("counts the short keep from the first failed read, not from the kept answer's read", async () => {
    const live = { phase: { kind: "live" }, changes_at: null };
    const t = counted((n) => (n === 1 ? live : null));
    await t.read("t-timed");
    // The timed re-read a minute on fails: the whole-stage phase stays.
    t.clock.now += 60_000;
    expect(await t.read("t-timed")).toEqual(live);
    t.clock.now += 10_000;
    expect(await t.read("t-timed")).toEqual(live);
    t.clock.now = T0 + 60_000 + TOURNEY_KEEP_MS + 1_000;
    expect(await t.read("t-timed")).toBeNull();
    expect(t.reads()).toBe(4);
  });

  it("starts the short keep anew after a good answer", async () => {
    const live = { phase: { kind: "live" }, changes_at: null };
    const t = counted((n) => (n === 1 || n === 3 ? live : null));
    await t.read("t-again");
    t.clock.now += 60_000;
    expect(await t.read("t-again")).toEqual(live); // fails at T+60 s
    t.clock.now += 10_000;
    expect(await t.read("t-again")).toEqual(live); // answers at T+70 s
    t.clock.now += 60_000;
    expect(await t.read("t-again")).toEqual(live); // fails at T+130 s
    t.clock.now += 25_000;
    expect(await t.read("t-again")).toEqual(live); // within 30 s of T+130 s, not of T+60 s
    expect(t.reads()).toBe(5);
  });

  it("keeps each event's own answer", async () => {
    const t = counted((n) => ({ phase: null, changes_at: null, n }));
    const [a, b] = await Promise.all([t.read("t-a"), t.read("t-b")]);
    expect(a).not.toEqual(b);
    expect(t.reads()).toBe(2);
  });
});
