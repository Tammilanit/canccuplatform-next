/**
 * The player card's badges (#1604): platform texts, so a visitor's page shows them in the
 * visitor's language; the card's data keeps them in English for the screens and the API.
 */
import { describe, expect, it } from "vitest";
import { cardOf } from "../src/player-card.js";
import { playerCardView } from "../src/pages/player-card-view.js";
import { translator } from "../src/pages/messages.js";

const won = (rank: number, day: number) => ({
  rank,
  session: `Session ${String(day)}`,
  starts_at: `2026-10-${String(10 + day)}T18:00:00Z`,
});
// Two podiums, a first win and two wins in a row.
const card = cardOf({ user_id: "u_a", name: "Nova" }, { points: 30, rank: 1 }, [
  won(1, 1),
  won(1, 2),
]);
const badges = (lang: string) =>
  [
    ...playerCardView(card, null, {}, translator(lang))
      .toString()
      .matchAll(/trn-pcard__badge">([^<]*)</g),
  ].map((m) => m[1]);

describe("the player card's badges", () => {
  it("are English in the card's data, for the screens", () => {
    expect(card.badges).toEqual(["Podium ×2", "First win", "Win streak ×2"]);
  });

  it("read in the page's language", () => {
    expect(badges("en")).toEqual(["Podium ×2", "First win", "Win streak ×2"]);
    expect(badges("fi")).toEqual(["Palkintopalli ×2", "Ensimmäinen voitto", "Voittoputki ×2"]);
  });

  it("say a single podium without a count", () => {
    const one = cardOf({ user_id: "u_b", name: "Juno" }, null, [won(3, 1)]);
    const html = playerCardView(one, null, {}, translator("fi")).toString();
    expect(html).toContain('trn-pcard__badge">Palkintopalli<');
  });
});
