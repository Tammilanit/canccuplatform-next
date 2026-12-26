// The player card's data (mockup 08 part 3, D24): one function for the organiser's finalists, the
// champions hero and, later, the finalist feed.
import { describe, expect, test } from "vitest";
import { html } from "@lanstage/ui";
import { cardOf, cardView } from "../src/player-card.js";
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
    // The same badges in parts, which a screen words in its language (#1606).
    expect(c.marks).toEqual([{ kind: "podium", n: 3 }, { kind: "first_win", n: 2 }, { kind: "streak", n: 2 }]); // prettier-ignore
    expect(cardView(c, null)).toMatchObject({
      badges: [{ text: "Podium ×3", kind: "podium", n: 3 }, { text: "First win", kind: "first_win", n: 2 }, { text: "Win streak ×2", kind: "streak", n: 2 }], // prettier-ignore
      best: { place: "1st", rank: 1, session: "Racer A" },
    });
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
  test("band with the name, picture, nickname, badges, season points and best result; no motto slot without a motto", () => {
    const withPhoto = playerCardView(card, "/p/1").toString();
    expect(withPhoto).toContain('class="trn-pcard__photo"');
    expect(withPhoto).toContain('class="trn-pcard__band"');
    expect(withPhoto).toContain("Player 1");
    expect(withPhoto).toContain('class="trn-pcard__badge">First win');
    expect(withPhoto).toMatch(/trn-pcard__big">9<\/strong>\s*<span>season points/);
    expect(withPhoto).toMatch(/trn-pcard__place">1st<\/strong>\s*<span>Racer A/);
    expect(withPhoto).not.toMatch(/motto/i);
    const without = playerCardView(card, null).toString();
    expect(without).toContain('class="trn-pcard__avatar"');
    expect(without).not.toContain("trn-pcard__photo");
    expect(playerCardView({ ...card, motto: "One more lap" }, null).toString()).toContain(
      "trn-pcard__motto",
    );
  });
  test("each card in a row takes another accent; the hero has two columns and no band", () => {
    const cls = (i: number) => playerCardView(card, null, { index: i }).toString();
    expect(cls(0)).toContain("trn-pcard--a0");
    expect(cls(1)).toContain("trn-pcard--a1");
    expect(cls(4)).toContain("trn-pcard--a0");
    const hero = playerCardView(card, "/p/1", {
      hero: { kicker: "Champion · Cup", after: html`<i>RANK</i>` },
    }).toString();
    expect(hero).toContain("trn-pcard--hero");
    expect(hero).not.toContain("trn-pcard__band");
    expect(hero.indexOf("trn-pcard__pic")).toBeLessThan(hero.indexOf("Champion · Cup"));
    expect(hero.indexOf("Champion · Cup")).toBeLessThan(hero.indexOf("RANK"));
  });
});
