// @vitest-environment happy-dom
// A late box's "as of 19:40" (#1493, E1; contracts/screen.md, Widgets, Late numbers; mockup 11,
// panel 1): beside the box's heading, only while its numbers are late.
import { describe, expect, it } from "vitest";
import { drawWidget } from "../src/widget.js";

const late = { stale: true, as_of: "2026-03-14T17:40:00Z", as_of_text: "as of 19:40" };
const VIEWS: Record<string, Record<string, unknown>> = {
  stats: { online: 231, in_voice: 64 },
  voice_rooms: { rooms: [{ name: "Lobby", member_count: 14 }] },
  now_playing: { available: true, games: [{ name: "Demo Racer", players: 18 }] },
  top_games: { window_hours: 96, games: [{ name: "Demo Racer", rank: 1, hours: 41, level: 10 }] },
  activity_graph: { label: "Online", bars: [] },
};

describe("a late box's as of", () => {
  it("stands in each bot box's heading, dimmed with the box", () => {
    for (const [type, view] of Object.entries(VIEWS)) {
      const el = drawWidget(type, null, { ...view, ...late }, undefined);
      const mark = el.querySelector(".lanstage-widget__title > .lanstage-widget__as-of");
      expect(mark?.textContent, type).toBe("as of 19:40");
      expect(el.classList.contains("lanstage-is-stale"), type).toBe(true);
    }
  });

  it("is not drawn while the numbers are live", () => {
    const el = drawWidget("stats", null, { ...VIEWS.stats, stale: false, as_of_text: "as of 19:40" }, undefined); // prettier-ignore
    expect(el.querySelector(".lanstage-widget__as-of")).toBeNull();
    const offline = drawWidget("stats", null, { ...VIEWS.stats, stale: true }, undefined);
    expect(offline.querySelector(".lanstage-widget__as-of")).toBeNull();
  });

  it("stands at the box's head when a theme's template draws no heading", () => {
    const templates = [{ name: "bare", widget: "stats", tree: [{ type: "text", value: "Bare" }] }];
    const el = drawWidget("stats", "bare", { ...VIEWS.stats, ...late }, templates);
    expect(el.firstElementChild?.classList.contains("lanstage-widget__as-of")).toBe(true);
  });
});
