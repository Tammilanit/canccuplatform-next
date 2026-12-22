/**
 * What the zone editor's pool rows say a widget is doing now (#923 sheet 01; src/studio/zone-live.ts):
 * showing in a box by the server's clock, news a box gives the next turn, or nothing to show.
 */
import { describe, expect, it } from "vitest";
import { poolNow } from "../src/studio/zone-live.js";

const NOW = Date.parse("2026-03-14T18:00:30Z");
const w = (widget: string, view: Record<string, unknown> = {}, extra = {}) => ({
  widget,
  template: null,
  embed: null,
  dwell_seconds: 30,
  stale_after_seconds: null,
  view: { qr: null, stale: false, empty: false, ...view },
  ...extra,
});
const region = (id: string, widgets: ReturnType<typeof w>[], order: number[]) => ({
  id,
  rotation: "sequence" as const,
  order,
  widgets,
});

describe("poolNow", () => {
  it("names the box a widget shows in now, news within 90 s, and what has nothing", () => {
    const regions = [
      // 18:00:30 is the second 30 s turn of an epoch-anchored cycle of two: the leaderboard.
      region("hero", [w("countdown"), w("leaderboard")], [0, 1]),
      region(
        "rail",
        [
          w("food_status", { empty: true }),
          w("stats", {}, { news_at: "2026-03-14T18:00:00Z" }),
          w("photo", {}, { news_at: "2026-03-14T17:50:00Z" }),
        ],
        [1],
      ),
      region("_hub_qr", [w("qr")], [0]),
    ];
    const now = poolNow(regions, "Pulse", "main", NOW, (id) => id.toUpperCase());
    expect(now.leaderboard).toEqual({ kind: "showing", box: "HERO", layout: "Pulse" });
    expect(now.stats).toEqual({ kind: "showing", box: "RAIL", layout: "Pulse" });
    expect(now.food_status).toEqual({ kind: "empty" });
    expect(now.photo).toBeUndefined();
    expect(now.countdown).toBeUndefined();
    expect(now.qr).toBeUndefined();
  });

  it("says news a widget not showing now has, with its minutes", () => {
    const regions = [
      region("hero", [w("countdown")], [0]),
      region("rail", [w("leaderboard", {}, { news_at: "2026-03-14T17:59:20Z" })], []),
    ];
    const now = poolNow(regions, "Pulse", "main", NOW, (id) => id);
    expect(now.leaderboard).toEqual({ kind: "news", minutes: 1 });
    // The event's news_seconds (#1486): 30 s of news is over 40 s after the mark.
    expect(poolNow(regions, "Pulse", "main", NOW, (id) => id, 30_000).leaderboard).toBeUndefined();
  });
});
