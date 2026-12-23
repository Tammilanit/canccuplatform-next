/**
 * Milestones are fired once per mark per event (#919): Screen keeps each mark an event's counts
 * reached in `screen_milestones`, so a count that dips and comes back, a statistics reset, a
 * restart or another container never fires the same mark again.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTenant } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import { contentFacts } from "../src/compose/content.js";
import { noSources } from "../src/compose/sources.js";
import type { BotGameHours } from "../src/compose/sources.js";
import { MemoryKv } from "../src/kv.js";
import {
  MILESTONE_HOLD_MS,
  milestoneKindsOf,
  milestoneView,
  recordMilestones,
} from "../src/compose/milestones.js";
import { keepPresence } from "../src/compose/stats.js";
import type { BotPlaying } from "../src/compose/sources.js";
import type { MilestoneCounts } from "../src/compose/milestones.js";
import { DATABASE_URL, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

const NOW = Date.parse("2026-01-01T12:00:00Z");
const MIN = 60_000;

describe.skipIf(!DATABASE_URL)("the milestones an event reached", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });

  const record = (tenant: string, counts: MilestoneCounts, at: number) =>
    withTenant(tenant, () => h.db.tenant((c) => recordMilestones(c, counts, at)));

  it("fires each mark once per event: a dip and a comeback, or a reset, fire nothing again", async () => {
    const first = await record("alpha", { online: 212, hours: null }, NOW);
    expect(milestoneView(first, NOW).view).toMatchObject({ kind: "online", value: 200 });
    // Still within the hold, from another container: the same mark, not a new one.
    const again = await record("alpha", { online: 230, hours: null }, NOW + MIN);
    expect(milestoneView(again, NOW + MIN).view).toMatchObject({
      value: 200,
      reached_at: new Date(NOW).toISOString(),
    });
    // The count dips and comes back past 200 an hour later: nothing new to celebrate.
    expect(await record("alpha", { online: 40, hours: null }, NOW + 30 * MIN)).toEqual([]);
    expect(await record("alpha", { online: 205, hours: null }, NOW + 60 * MIN)).toEqual([]);
    // The next mark is new.
    const next = await record("alpha", { online: 251, hours: 120 }, NOW + 90 * MIN);
    const at = NOW + 90 * MIN;
    expect(next.map((r) => [r.kind, r.value])).toEqual([
      ["hours", 100],
      ["online", 250],
    ]);
    expect(milestoneView(next, at).view).toMatchObject({ kind: "online", value: 250 });
    expect(milestoneView(next, at + MILESTONE_HOLD_MS).view).toBeNull();
  });

  it("keeps each event's marks apart", async () => {
    const other = await record("beta", { online: 120, hours: null }, NOW);
    expect(other.map((r) => r.value)).toEqual([50, 100]);
    const alpha = await withTenant("alpha", () =>
      h.db.tenant((c) => c.query("SELECT count(*)::int AS n FROM screen_milestones")),
    );
    expect(alpha.rows[0]?.n).toBe(6);
  });

  // The bot's window (here its last 24 hours) holds 40 player-hours; the event played 1,250
  // since the reset (#960).
  const hours: BotGameHours = {
    since: "2026-01-01T00:00:00Z",
    window_hours: 24,
    games: [{ game_id: "g_demo", name: "Demo Game", player_hours: 30, previous_rank: 1 }],
    others_hours: 10,
    total_hours: 1250,
  };
  const compose = (tenant: string, writes: boolean, answer = hours) =>
    withTenant(tenant, () =>
      contentFacts(
        { db: h.db, kv: new MemoryKv(() => NOW), sources: { ...noSources, botGameHours: () => Promise.resolve(answer) } }, // prettier-ignore
        { tenant_id: tenant, flags: {}, time_zone: "UTC" } as unknown as TenantContext,
        "main",
        new Set(["milestone"]),
        [],
        NOW,
        writes,
      ),
    );
  const kept = (tenant: string) =>
    withTenant(tenant, () =>
      h.db.tenant((c) => c.query("SELECT value FROM screen_milestones ORDER BY value")),
    );

  it("counts the hours mark from the bot's reset on, not over its window (#960)", async () => {
    const { facts } = await compose("gamma", true);
    expect(facts.milestone).toMatchObject({ kind: "hours", value: 1000 });
  });

  it("keeps no mark from a preview's compose, and shows the marks the screens reached (#960)", async () => {
    const preview = await compose("delta", false);
    expect(preview.facts.milestone).toBeNull();
    expect((await kept("delta")).rows).toEqual([]);
    await compose("delta", true);
    expect((await compose("delta", false)).facts.milestone).toMatchObject({ value: 1000 });
  });

  // The full screen's top game sits under "since the doors opened" (#1242): the window's player-
  // hours are the doors' only while the window reaches back to them.
  it("gives the top game's hours since the doors, never the window's (#1242)", async () => {
    const doors = "2025-12-29T12:00:00Z"; // 72 hours ago, the window 24
    const { facts } = await compose("epsilon", true, { ...hours, since: doors });
    expect(facts.milestone).toMatchObject({ since: doors, top_game: { name: "Demo Game", hours: null } }); // prettier-ignore
    // The doors 12 hours ago: the window holds every count since, so its hours are the doors'.
    const whole = await compose("epsilon", true);
    expect(whole.facts.milestone).toMatchObject({ top_game: { name: "Demo Game", hours: 30 } });
  });
  // Two more milestones (#1497, U8 A): people in voice, and players in one game.
  it("reaches people in voice and one game's players, each number once per event (#1497)", async () => {
    const first = await record("zeta", { online: null, hours: null, in_voice: 21, game: { name: "Demo Racer", players: 12 } }, NOW); // prettier-ignore
    expect(first.map((r) => [r.kind, r.value])).toEqual([
      ["game", 10],
      ["in_voice", 10],
      ["in_voice", 20],
    ]);
    // Another game reaching 10 later is not a new 10; its 20 is, named for that game.
    const later = await record("zeta", { online: null, hours: null, in_voice: 21, game: { name: "Block Builders", players: 22 } }, NOW + 60 * MIN); // prettier-ignore
    const card = milestoneView(later, NOW + 60 * MIN).view;
    expect(card).toMatchObject({ kind: "game", value: 20, value_text: "20", label: "of us in Block Builders", text: "20 of us in Block Builders" }); // prettier-ignore
    const voice = milestoneView(first, NOW).view;
    expect(voice).toMatchObject({ kind: "in_voice", value: 20, label: "in voice", text: "20 in voice" }); // prettier-ignore
  });

  it("switches each kind of milestone, today's two included (#1497)", () => {
    expect([...milestoneKindsOf((_k, fallback) => fallback)]).toEqual(["online", "hours", "in_voice", "game"]); // prettier-ignore
    const off: Record<string, unknown> = { milestone_online: false, milestone_game: false };
    expect([...milestoneKindsOf((k, fallback) => off[k] ?? fallback)]).toEqual(["hours", "in_voice"]); // prettier-ignore
  });

  const playing: BotPlaying = {
    available: true,
    as_of: null,
    games: [
      { game_id: "g_racer", name: "Demo Racer", player_count: 23 },
      { game_id: "g_duel", name: "Space Duel", player_count: 4 },
    ],
  };
  const live = async (tenant: string, kinds?: ReadonlySet<string>) => {
    const kv = new MemoryKv(() => NOW);
    await keepPresence(kv, tenant, { at: NOW, interval_seconds: 60, members: 300, online: 40, in_voice: 12 }); // prettier-ignore
    const sources = { ...noSources, botPlaying: () => Promise.resolve(playing) };
    const ctx = { tenant_id: tenant, flags: {}, time_zone: "UTC" } as unknown as TenantContext;
    const used = new Set(["milestone"]);
    const switches = kinds === undefined ? {} : { milestoneKinds: kinds as never };
    return withTenant(tenant, () => contentFacts({ db: h.db, kv, sources }, ctx, "main", used, [], NOW, true, undefined, undefined, switches)); // prettier-ignore
  };

  it("cheers the game with the most players and the people in voice from the live counts (#1497)", async () => {
    const { facts } = await live("eta");
    expect(facts.milestone).toMatchObject({ kind: "game", value: 20, text: "20 of us in Demo Racer" }); // prettier-ignore
    expect((await kept("eta")).rows.map((r: { value: number }) => r.value)).toEqual([10, 10, 20]);
  });

  it("keeps no mark of a kind switched off (#1497)", async () => {
    const { facts } = await live("theta", new Set(["online", "hours", "in_voice"]));
    expect(facts.milestone).toMatchObject({ kind: "in_voice", value: 10 });
    expect((await kept("theta")).rows).toEqual([{ value: 10 }]);
  });
});
