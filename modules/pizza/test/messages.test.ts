/** The Food pages' catalogs: Finnish says what English says, with the same placeholders. */
import { describe, expect, it } from "vitest";
import { CREW_STEP_NAMES } from "../src/pages/crew-views.js";
import { problems } from "@lanstage/kit";
import { EN, FI, isKey, translator } from "../src/pages/messages.js";

describe("the Food pages' messages", () => {
  it("has every English text in Finnish, each with the same placeholders (the coverage check)", () => {
    expect(problems(EN, FI)).toEqual([]);
  });

  it("has the words for every state, step-in, reminder and history line the pages name", () => {
    const named = [
      ...["open", "closed", "placed", "arrived", "done", "cancelled"].map((s) => `state.${s}`),
      ...CREW_STEP_NAMES.map((s) => `crew.do_${s.replace("-", "_")}`),
      ...["open_past_target", "closed_not_placed", "not_arrived", "released", "not_collected"].map(
        (k) => `reminder.${k}`,
      ),
      ...["released", "forced", "timeout"].map((r) => `history.released_${r}`),
      ...["handed_out", "holder", "timer"].map((r) => `history.done_${r}`),
      ...["opened", "claimed", "taken_over", "closed", "reopened", "placed", "arrived"].map(
        (k) => `history.${k}`,
      ),
      ...["reverted", "cancelled", "edited", "item_added", "item_changed", "item_removed"].map(
        (k) => `history.${k}`,
      ),
      ...["items_removed", "handed_out_all", "nudged", "last_call", "reminded"].map(
        (k) => `history.${k}`,
      ),
    ];
    for (const key of named) expect(isKey(key), key).toBe(true);
  });

  it("never calls the event's pages an app, a visitor's words (#1582)", () => {
    // A web page, not a mobile app. The order's history is the crew's, under Organiser tools.
    for (const [key, text] of Object.entries(EN)) {
      if (key.startsWith("history.")) continue;
      expect(text, key).not.toMatch(/\bapps?\b/i);
      expect((FI as Record<string, string>)[key], key).not.toMatch(/sovellu/i);
    }
  });

  it("fills placeholders, and falls back to English for a language without a catalogue", () => {
    expect(translator("fi")("order.title", { seq: 3, pizzeria: "Demo" })).toBe("Tilaus 3 · Demo");
    expect(translator("sv")("order.title", { seq: 3, pizzeria: "Demo" })).toBe("Order 3 · Demo");
  });
});
