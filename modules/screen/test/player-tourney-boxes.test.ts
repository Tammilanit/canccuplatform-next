// @vitest-environment happy-dom
/**
 * The player's side of #1495: the default templates draw heats' progress with the final's time,
 * the standings' quiet "corrected", and a countdown's struck session and its players.
 */
import { describe, expect, it } from "vitest";
import { drawWidget } from "../player/src/widget.js";
import { joinHeroAndRail } from "../player/src/hero-rail.js";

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

describe("a cancelled session in now and next (drawing 11, panel 7)", () => {
  // `state_text` as compose says it in English (widgets.ts): the label the row draws.
  const row = (name: string, state: string, at: string) => ({ id: name, name, state, state_text: (state[0]?.toUpperCase() ?? "") + state.slice(1), starts_at: at, starts_text: at.slice(11, 16), location: null, delay_minutes: 0 }); // prettier-ignore
  const view = {
    title: "Now and next",
    items: [row("Space Duel Heat 3", "cancelled", "2026-11-21T18:15:00Z"), row("Space Duel Heat 4", "next", "2026-11-21T19:10:00Z")], // prettier-ignore
    later: [row("Tower Siege Heat 1", "next", "2026-11-21T20:00:00Z")],
    qr: null,
    stale: false,
    empty: false,
  };
  const part = (key: string, role: string, type: string, v: Record<string, unknown>) => ({ key, role, type, template: null, view: v, dims: false, agenda: null }); // prettier-ignore

  it("keeps the struck row and shows the next session the hero does not show under it", () => {
    const hero = part("0:", "hero", "countdown", { label: "Space Duel Heat 4", target_at: "2026-11-21T19:10:00Z", qr: null, stale: false, empty: false }); // prettier-ignore
    const [, rail] = joinHeroAndRail([hero, part("0:", "rail", "agenda_now", view)], "UTC");
    expect(
      (rail?.view.items as { name: string; state: string }[]).map((r) => [r.name, r.state]),
    ).toEqual([
      ["Space Duel Heat 3", "cancelled"],
      ["Tower Siege Heat 1", "next"],
    ]);
  });

  it("strikes only the name and time; its state reads plain, in the countdown's tone", () => {
    const el = drawWidget("agenda_now", null, view, []);
    const struck = el.querySelector(".lanstage-widget__row--cancelled");
    expect(struck?.querySelector(".lanstage-widget__state")?.textContent).toBe("Cancelled");
    expect(struck?.querySelector(".lanstage-widget__name")?.textContent).toBe("Space Duel Heat 3");
  });
});
