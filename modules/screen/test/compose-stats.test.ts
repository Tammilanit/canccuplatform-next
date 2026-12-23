/** The Right now box's source (contracts/screen.md, `stats`, Trend arrows and Peaks). */
import { withTenant } from "@lanstage/kit";
import { describe, expect, it } from "vitest";
import { MemoryKv } from "../src/kv.js";
import { noSources } from "../src/compose/sources.js";
import type { Sources } from "../src/compose/sources.js";
import {
  checkinsMoved,
  keepPresence,
  peakOf,
  presenceChangesAt,
  presenceFacts,
  presenceOf,
  readStats,
  statsView,
  trendOf,
} from "../src/compose/stats.js";
import type { PresenceCount } from "../src/compose/stats.js";

const T0 = Date.parse("2026-01-01T22:00:00Z");
const MIN = 60_000;
const at = (minutesAgo: number, online: number, inVoice = 10): PresenceCount => ({
  at: T0 - minutesAgo * MIN,
  interval_seconds: 60,
  members: 400,
  online,
  in_voice: inVoice,
});
/** One count a minute for the last `minutes`, `online` as the function says. */
const series = (minutes: number, online: (m: number) => number): PresenceCount[] =>
  Array.from({ length: minutes + 1 }, (_, i) => at(minutes - i, online(minutes - i)));
const online = (c: PresenceCount) => c.online;

describe("presenceOf", () => {
  it("reads bot.presence.counted and refuses anything else", () => {
    const data = {
      counted_at: "2026-01-01T22:00:00Z",
      interval_seconds: 60,
      members: 400,
      online: 212,
      idle: 3,
      dnd: 1,
      in_voice: 36,
    };
    expect(presenceOf(data)).toEqual({
      at: T0,
      interval_seconds: 60,
      members: 400,
      online: 212,
      in_voice: 36,
    });
    expect(presenceOf({ ...data, online: -1 })).toBeNull();
    expect(presenceOf({ ...data, counted_at: "soon" })).toBeNull();
  });
});

describe("trendOf", () => {
  it("is absent under 20 minutes of counts", () => {
    expect(
      trendOf(
        series(15, () => 100),
        online,
        T0,
      ),
    ).toBeUndefined();
  });

  it("compares the last 10 minutes with the 10 before, past 3 % and 2", () => {
    expect(
      trendOf(
        series(25, (m) => (m < 10 ? 120 : 100)),
        online,
        T0,
      ),
    ).toBe("up");
    expect(
      trendOf(
        series(25, (m) => (m < 10 ? 80 : 100)),
        online,
        T0,
      ),
    ).toBe("down");
    // 2 % of 100 is no turn, and neither is a change of 1 on a small count.
    expect(
      trendOf(
        series(25, (m) => (m < 10 ? 102 : 100)),
        online,
        T0,
      ),
    ).toBe("flat");
    expect(
      trendOf(
        series(25, (m) => (m < 10 ? 11 : 10)),
        online,
        T0,
      ),
    ).toBe("flat");
  });

  it("reads on the whole minute, so an arrow holds at least 60 s", () => {
    const counts = [...series(25, () => 100), { ...at(0, 200), at: T0 + 30_000 }];
    expect(trendOf(counts, online, T0 + 59_000)).toBe("flat");
  });
});

describe("peakOf", () => {
  it("is the highest count and when it was first reached, in the event's time zone", () => {
    const counts = [at(120, 200), at(90, 231), at(60, 231), at(30, 150)];
    expect(peakOf(counts, online, "Europe/Helsinki")).toEqual({
      count: 231,
      at: new Date(T0 - 90 * MIN).toISOString(),
      time_text: "22:30",
    });
    expect(peakOf([], online, "UTC")).toBeUndefined();
  });

  it('is absent while the count was never above 0: no "peak 0" (#918)', () => {
    expect(peakOf([at(30, 0), at(10, 0)], online, "UTC")).toBeUndefined();
  });
});

describe("presenceFacts", () => {
  it("labels an hour of chat by its own start, as its peak, in a zone half an hour off UTC", () => {
    // The bot counts chat per UTC hour: 20:00Z starts at 01:30 in Kolkata, not at 01:00.
    const chat = [
      { at: T0 - 2 * 60 * MIN, messages: 40 },
      { at: T0 - 60 * MIN, messages: 90 },
    ];
    const facts = presenceFacts([], "Asia/Kolkata", T0, chat);
    expect(facts.messages).toEqual([
      { time_text: "01:30", value: 40 },
      { time_text: "02:30", value: 90 },
    ]);
    expect(facts.messages_peak).toMatchObject({ count: 90, time_text: "02:30" });
  });
});

describe("statsView", () => {
  it("is null with nothing counted and no check-ins read", () => {
    expect(statsView([], null, "UTC", T0)).toBeNull();
  });

  it("shows only `checked_in` while the bot counts nothing", () => {
    expect(statsView([], 164, "UTC", T0)).toEqual({ checked_in: 164 });
  });

  it("gives the check-ins a trend once 20 minutes of them are kept (#1030)", () => {
    const kept = (minutes: number, was: number, now: number) =>
      Array.from({ length: minutes + 1 }, (_, i) => ({ at: T0 - (minutes - i) * MIN, count: i <= 10 ? was : now })); // prettier-ignore
    const trend = (arrivals: { at: number; count: number }[]) =>
      statsView([], arrivals.at(-1)?.count ?? null, "UTC", T0, -Infinity, arrivals)?.checked_in_trend; // prettier-ignore
    expect(trend(kept(20, 100, 103))).toBe("up");
    expect(trend(kept(20, 100, 102))).toBe("flat");
    expect(trend(kept(20, 10, 11))).toBe("flat");
    expect(trend(kept(15, 100, 140))).toBeUndefined();
  });

  it("shows the latest counts with trends and peaks while they are live", () => {
    const view = statsView(
      series(25, (m) => (m < 10 ? 218 : 190)),
      164,
      "UTC",
      T0,
    );
    expect(view).toMatchObject({
      members: 400,
      online: 218,
      in_voice: 10,
      online_trend: "up",
      in_voice_trend: "flat",
      members_trend: "flat",
      checked_in: 164,
      online_peak: { count: 218, time_text: "21:51" },
      in_voice_peak: { count: 10, time_text: "21:35" },
    });
  });

  it("takes the peaks only from the statistics' reset on, the live counts and trends as ever", () => {
    // 300 online 20 minutes ago, before the organiser's reset 15 minutes ago (#917).
    const counts = series(25, (m) => (m === 20 ? 300 : m < 10 ? 218 : 190));
    const view = statsView(counts, null, "UTC", T0, T0 - 15 * MIN);
    expect(view).toMatchObject({
      online: 218,
      online_trend: "up",
      online_peak: { count: 218, time_text: "21:51" },
      in_voice_peak: { count: 10, time_text: "21:45" },
    });
    expect(statsView(counts, null, "UTC", T0)).toMatchObject({ online_peak: { count: 300 } });
  });

  it("says nothing of a peak in voice while nobody has been in voice (#918)", () => {
    const view = statsView([at(2, 12, 0), at(1, 12, 0)], null, "UTC", T0);
    expect(view).toMatchObject({ online: 12, in_voice: 0, online_peak: { count: 12 } });
    expect(view).not.toHaveProperty("in_voice_peak");
  });

  it("draws the graph's highest bar at the peak, so its scale always holds it (#918)", () => {
    // 14 online for one minute of an hour that is 5 the rest of the time.
    const counts = series(40, (m) => (m === 12 ? 14 : 5));
    const facts = presenceFacts(counts, "UTC", T0);
    const highest = Math.max(...facts.online.map((h) => h.value));
    expect(facts.online_peak).toMatchObject({ count: 14 });
    expect(highest).toBe(14);
  });

  it("keeps the counts for 15 minutes after the bot went quiet, then leaves them out (#1493)", () => {
    // Late numbers stay, dimmed with their time (fresh.ts); past 15 minutes they go.
    expect(statsView([at(14, 200)], null, "UTC", T0)).toMatchObject({ online: 200 });
    expect(statsView([at(16, 200)], null, "UTC", T0)).toBeNull();
  });
});

describe("presenceChangesAt", () => {
  it("is the end of the newest hour while that hour is going on, by the event's hour (#1142)", () => {
    // T0 is 22:00Z, 03:30 in Kolkata: a count at 21:50Z falls in its 03:00 hour, which ends at 22:30Z.
    expect(presenceChangesAt([at(10, 5)], "UTC", T0)).toBe(T0 - 10 * MIN + 24 * 60 * MIN);
    expect(presenceChangesAt([at(10, 5), at(0, 5)], "UTC", T0)).toBe(T0 + 60 * MIN);
    expect(presenceChangesAt([at(10, 5)], "Asia/Kolkata", T0)).toBe(T0 + 30 * MIN);
  });

  it("is when the oldest kept count leaves the 24 hours once the newest hour has ended", () => {
    const counts = [at(24 * 60 - 7, 3), at(90, 5), at(70, 5)];
    expect(presenceChangesAt(counts, "UTC", T0)).toBe(T0 + 7 * MIN);
  });

  it("reads the hours of chat too: their end to the minute, and their leaving", () => {
    const chat = [{ at: T0 - 20 * MIN + 15_000, messages: 40 }];
    expect(presenceChangesAt([], "UTC", T0, chat)).toBe(T0 + 40 * MIN);
    const old = [{ at: T0 - 24 * 60 * MIN + 5 * MIN, messages: 9 }, { at: T0 - 2 * 60 * MIN, messages: 40 }]; // prettier-ignore
    expect(presenceChangesAt([], "UTC", T0, old)).toBe(T0 + 5 * MIN);
  });

  it("is null with nothing kept", () => {
    expect(presenceChangesAt([], "UTC", T0)).toBeNull();
  });
});

describe("readStats", () => {
  const sources = (counts: (number | null)[]): Sources & { reads: number } => {
    const s = {
      ...noSources,
      reads: 0,
      checkinCount: () => {
        s.reads += 1;
        return Promise.resolve(counts[s.reads - 1] ?? null);
      },
    };
    return s;
  };

  it("keeps the bot's counts for 24 hours, read in the event's context", async () => {
    const kv = new MemoryKv(() => T0);
    await keepPresence(kv, "alpha", at(1, 212));
    await keepPresence(kv, "alpha", at(1, 212));
    await keepPresence(kv, "beta", at(1, 5));
    const read = await withTenant("alpha", () => readStats(kv, noSources, "alpha", "UTC", T0));
    expect(read.view).toMatchObject({ online: 212, online_peak: { count: 212 } });
    const later = T0 + 24 * 3_600_000;
    const gone = await withTenant("alpha", () => readStats(kv, noSources, "alpha", "UTC", later));
    expect(gone.view).toBeNull();
  });

  it("reads the check-ins at the first build and after a check-in, at most every 10 s", async () => {
    const kv = new MemoryKv(() => T0);
    const notify = sources([3, 4, 5]);
    const read = (now: number) =>
      withTenant("alpha", () => readStats(kv, notify, "alpha", "UTC", now));
    expect((await read(T0)).view).toEqual({ checked_in: 3 });
    expect((await read(T0 + 30_000)).view).toEqual({ checked_in: 3 });
    expect(notify.reads).toBe(1);
    await checkinsMoved(kv, "alpha");
    expect(await read(T0 + 31_000)).toEqual({ view: { checked_in: 4 }, changesAt: null });
    await checkinsMoved(kv, "alpha");
    // Read 4 s ago: the next read waits until 10 s have passed, and the build plans it.
    expect(await read(T0 + 35_000)).toEqual({ view: { checked_in: 4 }, changesAt: T0 + 41_000 });
    expect((await read(T0 + 41_000)).view).toEqual({ checked_in: 5 });
    expect(notify.reads).toBe(3);
  });

  it("reads again after a check-in that lands while Notify counts", async () => {
    const kv = new MemoryKv(() => T0);
    const counts = [40, 41, 42];
    let reads = 0;
    const notify: Sources = {
      ...noSources,
      checkinCount: async () => {
        reads += 1;
        // Member 42 checks in after Notify counted 41, before this read returns.
        if (reads === 2) await checkinsMoved(kv, "alpha");
        return counts[reads - 1] ?? null;
      },
    };
    const read = (now: number) =>
      withTenant("alpha", () => readStats(kv, notify, "alpha", "UTC", now));
    expect((await read(T0)).view).toEqual({ checked_in: 40 });
    await checkinsMoved(kv, "alpha");
    expect((await read(T0 + 20_000)).view).toEqual({ checked_in: 41 });
    expect((await read(T0 + 40_000)).view).toEqual({ checked_in: 42 });
    expect(reads).toBe(3);
  });

  it("tries again at the next build when the read after a check-in fails", async () => {
    const kv = new MemoryKv(() => T0);
    const notify = sources([3, null, 4]);
    const read = (now: number) =>
      withTenant("alpha", () => readStats(kv, notify, "alpha", "UTC", now));
    expect((await read(T0)).view).toEqual({ checked_in: 3 });
    await checkinsMoved(kv, "alpha");
    expect((await read(T0 + 20_000)).view).toEqual({ checked_in: 3 });
    expect((await read(T0 + 40_000)).view).toEqual({ checked_in: 4 });
    expect(notify.reads).toBe(3);
  });

  it("reads the check-ins again once the kept count is 5 minutes old", async () => {
    // Notify also lowers its count without an event (a member deleting their data, retention).
    const kv = new MemoryKv(() => T0);
    const notify = sources([41, 40]);
    const read = (now: number) =>
      withTenant("alpha", () => readStats(kv, notify, "alpha", "UTC", now));
    expect((await read(T0)).view).toEqual({ checked_in: 41 });
    expect((await read(T0 + 5 * MIN - 1)).view).toEqual({ checked_in: 41 });
    expect((await read(T0 + 5 * MIN)).view).toEqual({ checked_in: 40 });
    expect(notify.reads).toBe(2);
  });

  it("says when the latest count stops being drawn, so a stopped bot's numbers go then", async () => {
    const kv = new MemoryKv(() => T0);
    // Counted a minute ago: drawn for 15 minutes from it (#1493), until 14 minutes from now.
    await keepPresence(kv, "alpha", at(1, 212));
    const read = (now: number) =>
      withTenant("alpha", () => readStats(kv, noSources, "alpha", "UTC", now));
    const live = await read(T0);
    expect(live.view).toMatchObject({ online: 212 });
    expect(live.changesAt).toBe(T0 + 14 * MIN + 1);
    expect((await read(T0 + 14 * MIN)).view).toMatchObject({ online: 212 });
    expect(await read(T0 + 14 * MIN + 1)).toEqual({ view: null, changesAt: null });
  });
});
