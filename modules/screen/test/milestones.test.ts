/**
 * Milestones are fired once per mark per event (#919): Screen keeps each mark an event's counts
 * reached in `screen_milestones`, so a count that dips and comes back, a statistics reset, a
 * restart or another container never fires the same mark again.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTenant } from "@canccu/kit";
import { MILESTONE_HOLD_MS, milestoneView, recordMilestones } from "../src/compose/milestones.js";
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
});
