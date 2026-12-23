/**
 * The marks that make the numbers feel alive (#1497; L6 B, O7; contracts/screen.md, Live marks):
 * BUSY on the busiest voice room with 5 or more people, "+12 in 10 min" on Right now when 5 or
 * more came online within 10 minutes. The limits are the event's settings, each mark can be
 * switched off, at most one mark in a box, a mark holds and never flickers around its limit, and
 * none fires after a Discord outage.
 */
import { tenantKey, withTenant } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import { describe, expect, it } from "vitest";
import { keepVoice, readVoice, voiceView } from "../src/compose/bot-live.js";
import { contentFacts } from "../src/compose/content.js";
import { freshFields } from "../src/compose/fresh.js";
import { DEFAULT_MARKS, MARK_HOLD_MS, marksOf, rushOf } from "../src/compose/live-marks.js";
import type { LiveMarks } from "../src/compose/live-marks.js";
import type { PresenceCount } from "../src/compose/stats.js";
import { noSources } from "../src/compose/sources.js";
import { MemoryKv } from "../src/kv.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const MIN = 60_000;
const room = (name: string, n: number) => ({ channel_id: `c_${name}`, name, member_count: n });
const hist = (at: number, rooms: Record<string, number>) => ({ at, rooms });

describe("the marks' settings", () => {
  it("reads the limits and switches, the defaults for a value never saved or out of range", () => {
    expect(DEFAULT_MARKS).toEqual({ busy: 5, rush: { people: 5, minutes: 10 } });
    expect(marksOf((_k, fallback) => fallback)).toEqual(DEFAULT_MARKS);
    const saved: Record<string, unknown> = { busy_mark_people: 8, rush_mark_people: 12, rush_mark_minutes: 15 }; // prettier-ignore
    expect(marksOf((k, fallback) => saved[k] ?? fallback)).toEqual({ busy: 8, rush: { people: 12, minutes: 15 } }); // prettier-ignore
    const bad: Record<string, unknown> = { busy_mark_people: 0, rush_mark_people: "x", rush_mark_minutes: 2.5 }; // prettier-ignore
    expect(marksOf((k, fallback) => bad[k] ?? fallback)).toEqual(DEFAULT_MARKS);
    const off: Record<string, unknown> = { busy_mark: false, rush_mark: false };
    expect(marksOf((k, fallback) => off[k] ?? fallback)).toEqual({ busy: null, rush: null });
  });
});

describe("BUSY on a voice room", () => {
  it("marks the busiest room at the limit, and only that one: at most one mark in a box", () => {
    const rooms = [room("Lounge", 7), room("Squad", 9), room("Duo", 2)];
    const view = voiceView(rooms, [], T0, 5) as { rooms: Record<string, unknown>[] };
    expect(view.rooms.map((r) => [r.name, r.busy])).toEqual([
      ["Squad", true],
      ["Lounge", undefined],
      ["Duo", undefined],
    ]);
  });

  it("marks nothing under the limit, with the mark switched off, or without a limit given", () => {
    const rooms = [room("Lounge", 4), room("Squad", 3)];
    expect(JSON.stringify(voiceView(rooms, [], T0, 5))).not.toContain("busy");
    expect(JSON.stringify(voiceView([room("Squad", 9)], [], T0, null))).not.toContain("busy");
    expect(JSON.stringify(voiceView([room("Squad", 9)], [], T0))).not.toContain("busy");
    expect(JSON.stringify(voiceView([room("Squad", 9)], [], T0, 10))).not.toContain("busy");
  });

  it("holds through a dip under the limit, so it never flickers, and ends after the hold", () => {
    // 5, then 4: the count a minute ago still holds the mark.
    const history = [hist(T0 - MIN, { c_Squad: 5 }), hist(T0, { c_Squad: 4 })];
    const held = voiceView([room("Squad", 4)], history, T0, 5) as { rooms: { busy?: boolean }[] };
    expect(held.rooms[0]?.busy).toBe(true);
    const later = T0 - MIN + MARK_HOLD_MS;
    const gone = voiceView([room("Squad", 4)], history, later, 5) as { rooms: { busy?: boolean }[] }; // prettier-ignore
    expect(gone.rooms[0]?.busy).toBeUndefined();
  });

  it("says when the hold ends, so the zone is built again then", async () => {
    const kv = new MemoryKv(() => T0);
    await keepVoice(kv, "alpha", { at: T0 - MIN, interval_seconds: 60, rooms: [room("Squad", 6)] });
    await keepVoice(kv, "alpha", { at: T0, interval_seconds: 60, rooms: [room("Squad", 3)] });
    const read = await withTenant("alpha", () => readVoice(kv, noSources, "alpha", T0, undefined, 5)); // prettier-ignore
    expect((read.view as { rooms: { busy?: boolean }[] }).rooms[0]?.busy).toBe(true);
    expect(read.changesAt).toBe(T0 - MIN + MARK_HOLD_MS);
  });

  it("leaves a late box: no mark on numbers that are not news", () => {
    const view = { rooms: [{ name: "Squad", member_count: 9, busy: true }] };
    const late = { timeZone: "UTC", botLate: { voice: { as_of: T0, state: "late" as const } } };
    expect(JSON.stringify(freshFields("voice_rooms", view, late))).not.toContain("busy");
  });
});

/** A count a minute, oldest first, of `online` people. */
const counts = (online: readonly number[], end = T0): PresenceCount[] =>
  online.map((n, i) => ({ at: end - (online.length - 1 - i) * MIN, interval_seconds: 60, members: 400, online: n, in_voice: 10 })); // prettier-ignore
const RUSH = { people: 5, minutes: 10 };

describe("+12 in 10 min on Right now", () => {
  it("counts the rise over the fewest online in the window, in the words the hall reads", () => {
    const rush = rushOf(counts([100, 98, 101, 104, 108, 110]), T0, RUSH);
    expect(rush?.view).toEqual({ by: 12, minutes: 10, text: "+12 in 10 min" });
  });

  it("is none under the limit, switched off, or from counts older than its window", () => {
    expect(rushOf(counts([100, 102, 104]), T0, RUSH)).toBeNull();
    expect(rushOf(counts([100, 110]), T0, null)).toBeNull();
    // 90 a quarter of an hour ago, then a slow climb: within 10 minutes the rise is 3.
    const slow = [90, ...Array<number>(12).fill(100), 101, 102, 103];
    expect(rushOf(counts(slow), T0, RUSH)).toBeNull();
    // 90 five minutes ago: a rush in 5 minutes, none in 1.
    const jump = counts([90, 100, 100, 100, 100, 103]);
    expect(rushOf(jump, T0, { people: 5, minutes: 1 })).toBeNull();
    expect(rushOf(jump, T0, { people: 5, minutes: 5 })?.view.text).toBe("+13 in 5 min");
  });

  it("never fires after a Discord outage: counts across a gap are not compared", () => {
    // 60 online, then no count for 5 minutes (the bot counts nothing while Discord is out), then 90.
    const before = counts([60, 60], T0 - 6 * MIN);
    const after = counts([90, 91], T0);
    expect(rushOf([...before, ...after], T0, RUSH)).toBeNull();
  });

  it("holds the biggest rise for the hold after its last count at the limit, then ends", () => {
    // A one-minute window, so the rise leaves it at the next count: 12, then none.
    const minute = { people: 5, minutes: 1 };
    const flat = [...counts([100, 112]), ...counts([111, 110], T0 + 2 * MIN)];
    const held = rushOf(flat, T0 + 2 * MIN, minute);
    expect(held?.view.text).toBe("+12 in 1 min");
    expect(held?.until).toBe(T0 + MARK_HOLD_MS);
    expect(rushOf(flat, T0 + MARK_HOLD_MS, minute)).toBeNull();
    // Within its window a rush stays a rush: the same climb read over 10 minutes holds on.
    expect(rushOf(flat, T0 + MARK_HOLD_MS, RUSH)?.view.text).toBe("+11 in 10 min");
  });

  it("leaves a late box", () => {
    const view = { online: 112, rush: { by: 12, minutes: 10, text: "+12 in 10 min" } };
    const late = { timeZone: "UTC", botLate: { presence: { as_of: T0, state: "late" as const } } };
    expect(freshFields("stats", view, late)).not.toHaveProperty("rush");
  });
});

describe("the marks on the composed boxes", () => {
  const ctx = { tenant_id: "alpha", flags: {}, time_zone: "UTC" } as unknown as TenantContext;
  const compose = async (marks?: LiveMarks) => {
    const kv = new MemoryKv(() => T0);
    for (const c of counts([100, 104, 112]))
      await withTenant("alpha", () => kv.addExpiring(tenantKey("screen", "presence", "counts"), JSON.stringify(c), c.at + 24 * 60 * MIN)); // prettier-ignore
    await keepVoice(kv, "alpha", { at: T0, interval_seconds: 60, rooms: [room("Squad", 6), room("Lounge", 5)] }); // prettier-ignore
    const used = new Set(["stats", "voice_rooms"]);
    const switches = marks === undefined ? {} : { marks };
    return withTenant("alpha", () => contentFacts({ db: {} as never, kv, sources: noSources }, ctx, "main", used, [], T0, true, undefined, undefined, switches)); // prettier-ignore
  };

  it("draws BUSY and the rush by the event's settings, the defaults when none are saved", async () => {
    const { facts } = await compose();
    expect(facts.stats).toMatchObject({ online: 112, rush: { text: "+12 in 10 min" } });
    expect((facts.voice as { rooms: { busy?: boolean }[] }).rooms.map((r) => r.busy)).toEqual([true, undefined]); // prettier-ignore
    const off = await compose({ busy: null, rush: null });
    expect(JSON.stringify([off.facts.stats, off.facts.voice])).not.toMatch(/busy|rush/);
  });
});
