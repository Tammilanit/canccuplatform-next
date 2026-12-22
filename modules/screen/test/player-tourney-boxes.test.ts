// @vitest-environment happy-dom
/**
 * The player's side of #1495: the default templates draw heats' progress with the final's time,
 * the standings' quiet "corrected", and a countdown's struck session and its players.
 */
import { describe, expect, it } from "vitest";
import { drawWidget } from "../player/src/widget.js";

const draw = (type: string, view: Record<string, unknown>) =>
  drawWidget(type, null, { qr: null, stale: false, empty: false, ...view }, []);
const text = (el: Element, sel: string) => el.querySelector(sel)?.textContent ?? null;

describe("the tournament's boxes", () => {
  it("draws a session of heats: the heat, a step per heat, done and live, and the final", () => {
    const el = draw("tournament_progress", {
      title: "Demo Cup",
      text: "Heat 2 of 4",
      line: "Heat 1 done · heat 2 live",
      level: 3,
      stepped: true,
      steps: [{ state: "done" }, { state: "live" }, { state: "next" }, { state: "next" }],
      final_text: "Final at 22:30",
    });
    expect(text(el, ".lanstage-widget__big")).toBe("Heat 2 of 4");
    const steps = [...el.querySelectorAll(".lanstage-widget__heat-steps > span")];
    expect(steps.map((s) => s.className.split("--")[1])).toEqual(["done", "live", "next", "next"]);
    expect(el.querySelector(".lanstage-widget__tourney-bar")).toBeNull();
    // Drawing 06's order: the heat, the bar, the sentence, the final.
    const parts = [...el.children].map((c) => c.className.split(" ")[0]?.replace("lanstage-widget__", "")); // prettier-ignore
    expect(parts.slice(-4)).toEqual(["big", "heat-steps", "progress-line", "progress-final"]);
    expect(text(el, ".lanstage-widget__progress-final")).toBe("Final at 22:30");
  });

  it("draws the plain bar for more heats than fit, and for a bracket", () => {
    const el = draw("tournament_progress", { title: "Demo Cup", text: "Heat 6 of 12", level: 4 });
    expect(el.querySelector(".lanstage-widget__tourney-bar--4")).not.toBeNull();
    expect(el.querySelector(".lanstage-widget__heat-steps")).toBeNull();
  });

  it("marks the standings corrected only while the view says so", () => {
    const rows = [{ rank: 1, name: "Ann", points: 21 }];
    expect(text(draw("leaderboard", { title: "Standings", rows, corrected: true }), ".lanstage-widget__corrected")).toBe("corrected"); // prettier-ignore
    expect(draw("leaderboard", { title: "Standings", rows }).querySelector(".lanstage-widget__corrected")).toBeNull(); // prettier-ignore
  });

  it("strikes a cancelled session through over the countdown, with the next one's players", () => {
    const el = draw("countdown", {
      label: "Tower Siege Heat 4",
      target_at: "2026-11-21T19:10:00Z",
      players: 16,
      struck: { label: "Space Duel Heat 3", state: "cancelled", state_text: "cancelled" },
    });
    expect(text(el, ".lanstage-widget__struck-name")).toBe("Space Duel Heat 3");
    expect(text(el, ".lanstage-widget__struck-state")).toBe("cancelled");
    expect(text(el, ".lanstage-widget__teams")).toBe("16 players");
  });
});
