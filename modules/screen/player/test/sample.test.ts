// @vitest-environment happy-dom
// "Preview with sample data" (#1498, O3; contracts/screen.md, Widgets): a box Studio's preview
// filled with sample data says "Sample" where a late box says "as of", whatever drew it.
import { describe, expect, it } from "vitest";
import { drawWidget } from "../src/widget.js";

const VIEWS: Record<string, Record<string, unknown>> = {
  stats: { online: 231, in_voice: 64 },
  voice_rooms: { rooms: [{ name: "Lobby", member_count: 14 }] },
  now_playing: { available: true, games: [{ name: "Demo Racer", players: 18 }] },
  top_games: { window_hours: 24, games: [{ name: "Demo Racer", rank: 1, hours: 41, level: 10 }] },
  activity_graph: { label: "Online", bars: [] },
};

describe("a sample box", () => {
  it("says Sample in each box, a graph's in its head, never dimmed", () => {
    for (const [type, view] of Object.entries(VIEWS)) {
      const el = drawWidget(type, null, { ...view, sample: true, stale: false }, undefined);
      const at = type === "activity_graph" ? ":scope > .lanstage-widget__head > " : ":scope > ";
      expect(el.querySelector(`${at}.lanstage-widget__sample`)?.textContent, type).toBe("Sample");
      expect(el.classList.contains("lanstage-is-stale"), type).toBe(false);
    }
  });

  it("says nothing for real numbers", () => {
    const el = drawWidget("stats", null, { ...VIEWS.stats, stale: false }, undefined);
    expect(el.querySelector(".lanstage-widget__sample")).toBeNull();
  });

  it("says it whatever its theme's template draws", () => {
    const templates = [{ name: "bare", widget: "stats", tree: [{ type: "text", value: "Bare" }] }];
    const el = drawWidget("stats", "bare", { ...VIEWS.stats, sample: true }, templates);
    expect(el.querySelector(":scope > .lanstage-widget__sample")?.textContent).toBe("Sample");
  });
});
