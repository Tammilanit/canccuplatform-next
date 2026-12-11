/**
 * The run of show's short day (#1088, frame 10a; player/src/run-of-show.ts): the rows after the
 * next item's card, each once. The rail's rows take in the items after next (hero-rail.ts, #397)
 * only where no short day lists them already: frame r2-10c's tall box drew "Demo Game Warm-up"
 * twice, once as a row and once in the day.
 */
import { describe, expect, it } from "vitest";
import { joinHeroAndRail } from "../player/src/hero-rail.js";
import type { Part } from "../player/src/hero-rail.js";

const row = (id: string) => ({ id, name: id, state: "next", starts_at: "2026-12-11T20:00:00Z" });
const part = (view: Record<string, unknown>): Part => ({ key: "rail", role: "rail", type: "agenda_now", template: null, view, dims: false, agenda: null }); // prettier-ignore

describe("the run of show's day", () => {
  it("lists each item once: the card's row, then the day", () => {
    const view = { items: [row("a")], later: [row("b"), row("c")], day: [row("b"), row("c")] };
    const [drawn] = joinHeroAndRail([part(view)], "UTC");
    const v = drawn?.view as { items: { id: string }[]; day: { id: string }[] };
    expect([...v.items, ...v.day].map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("moves the day's first item up to Next when the hero shows the next one", () => {
    const hero: Part = { ...part({ label: "a", target_at: "2026-12-11T20:00:00Z" }), key: "hero", role: "hero", type: "countdown" }; // prettier-ignore
    const view = { items: [row("a")], later: [row("b"), row("c")], day: [row("b"), row("c")] };
    const drawn = joinHeroAndRail([hero, part(view)], "UTC")[1]?.view as { items: { id: string }[]; day: { id: string }[]; empty?: boolean }; // prettier-ignore
    expect(drawn.empty).toBeUndefined();
    expect([drawn.items.map((r) => r.id), drawn.day.map((r) => r.id)]).toEqual([["b"], ["c"]]);
  });

  it("still takes the items after next into a rail with no day (#397)", () => {
    const [drawn] = joinHeroAndRail([part({ items: [row("a")], later: [row("b")] })], "UTC");
    expect((drawn?.view.items as { id: string }[]).map((r) => r.id)).toEqual(["a", "b"]);
  });
});
