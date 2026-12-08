/**
 * Coming next never repeats the hero (#1006): the run of show leaves out the item the hero shows,
 * also among what comes after next (`later`), which the rail shows once the hero takes its next
 * row. The PO's live screen: a hero of tonight's highlight (a later item, with the next item in
 * its chip) and Coming next listing that same highlight under the next item.
 */
import { describe, expect, it } from "vitest";
import { joinHeroAndRail } from "../src/hero-rail.js";
import type { Part } from "../src/hero-rail.js";
import type { View } from "../src/widget.js";

const DOORS = "2026-12-08T14:00:00Z";
const GROUPS = "2026-12-08T15:00:00Z";
const row = (id: string, name: string, starts_at: string) => ({ id, name, state: "next", starts_at, location: null, delay_minutes: 0 }); // prettier-ignore
const doors = row("it_doors", "Doors open", DOORS);
const groups = row("it_groups", "Tournament: group stage", GROUPS);
const warmUp = row("it_warm", "Demo Game Warm-up", GROUPS);

const base = { qr: null, stale: false, empty: false };
const part = (key: string, role: string, type: string, view: View): Part => ({
  key, role, type, template: null, view: { ...base, ...view }, dims: false, agenda: null,
}); // prettier-ignore

const namesIn = (parts: (Part | null)[]): unknown[] =>
  (parts.find((p) => p?.type === "agenda_now")?.view.items as { name: string }[]).map(
    (r) => r.name,
  );

describe("Coming next beside the hero", () => {
  const rail = part("1:", "rail", "agenda_now", { items: [doors], later: [groups, warmUp] });

  it("starts from the item after the hero's when the hero shows the next item", () => {
    const hero = part("0:", "hero", "countdown", { label: "Doors open", target_at: DOORS });
    expect(namesIn(joinHeroAndRail([hero, rail], "UTC"))).toEqual([
      "Tournament: group stage",
      "Demo Game Warm-up",
    ]);
  });

  it("leaves out a later item the hero shows, so the highlight is not listed twice", () => {
    const chip = { label: "Doors open", target_at: DOORS };
    const hero = part("0:", "hero", "countdown", { label: "Tournament: group stage", target_at: GROUPS, chip }); // prettier-ignore
    expect(namesIn(joinHeroAndRail([hero, rail], "UTC"))).toEqual([
      "Doors open",
      "Demo Game Warm-up",
    ]);
  });
});
