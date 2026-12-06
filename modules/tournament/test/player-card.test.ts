// The player card's data (mockup 08 part 3, D24): one function for the organiser's finalists, the
// champions hero and, later, the finalist feed.
import { describe, expect, test } from "vitest";
import { cardOf } from "../src/player-card.js";
import { playerCardView } from "../src/pages/player-card-view.js";

const entry = (rank: number | null, session: string, at: number) => ({
  rank,
  session,
  starts_at: new Date(Date.UTC(2026, 0, 1, at)).toISOString(),
});

describe("cardOf", () => {
  test("badges from results: podiums, first win, a win streak; the best result with its session", () => {
    const c = cardOf({ user_id: "u1", name: "Player 1" }, { points: 14, rank: 2 }, [
      entry(1, "Racer A", 1),
      entry(1, "Racer B", 2),
      entry(3, "Cards", 3),
      entry(null, "Chess", 4),
    ]);
    expect(c.badges).toEqual(["Podium ×3", "First win", "Win streak ×2"]);
    expect(c.points).toBe(14);
    expect(c.best).toEqual({ place: 1, session: "Racer A" });
  });

  test("no result yet: no badge, no best result", () => {
    const c = cardOf({ user_id: "u2", name: "Player 2" }, null, []);
    expect(c.badges).toEqual([]);
    expect(c.best).toBeNull();
    expect(c.points).toBe(0);
  });

  test("a streak is consecutive sessions the person played; a miss breaks it", () => {
    const c = cardOf({ user_id: "u3", name: "P" }, { points: 5, rank: 1 }, [
      entry(1, "A", 1),
      entry(2, "B", 2),
      entry(1, "C", 3),
    ]);
    expect(c.badges).toEqual(["Podium ×3", "First win"]);
  });
});

describe("playerCardView", () => {
  const card = cardOf({ user_id: "u1", name: "Player 1" }, { points: 9, rank: 1 }, [
    entry(1, "Racer A", 1),
  ]);
  test("the nickname, badges, points and best result; the photo or the avatar; no motto slot", () => {
    const withPhoto = playerCardView(card, "/p/1").toString();
    expect(withPhoto).toContain('class="trn-pcard__photo"');
    expect(withPhoto).toContain("Player 1");
    expect(withPhoto).toContain("First win");
    expect(withPhoto).toContain("9 points");
    expect(withPhoto).toContain("1st · Racer A");
    expect(withPhoto).not.toMatch(/motto/i);
    const without = playerCardView(card, null).toString();
    expect(without).toContain('class="trn-pcard__avatar"');
    expect(without).not.toContain("trn-pcard__photo");
  });
});
