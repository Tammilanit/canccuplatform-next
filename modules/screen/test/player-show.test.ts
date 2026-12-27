// @vitest-environment happy-dom
/**
 * The player's side of #950: each of the evening's stories drawn from the view compose builds
 * (src/compose/show.ts) as sheet 24 draws it, and the spotlights, the stat highlights and the
 * best moments dealt one at a time by the server's clock (tourney-motion.ts).
 */
import { describe, expect, it } from "vitest";
import { drawWidget } from "../player/src/widget.js";
import { DEAL_MS, dealFinalists } from "../player/src/tourney-motion.js";
import { setLanguage } from "../player/src/words.js";
import { showFields } from "../src/compose/show.js";
import { words } from "../src/compose/words.js";
import type { TourneyFeed } from "../src/compose/tourney.js";

const BASE = { phase: null, bracket: null, leaderboard: null, progress: null, finalists: null, changes_at: null }; // prettier-ignore

function drawn(type: string, over: Partial<TourneyFeed>): HTMLElement {
  const view = showFields(type, { ...BASE, ...over }) ?? {};
  return drawWidget(type, null, { qr: null, stale: false, empty: false, ...view }, []);
}

const texts = (el: Element, selector: string) =>
  [...el.querySelectorAll(selector)].map((n) => n.textContent.replace(/\s+/g, " ").trim());

const card = (name: string, headline: string) => ({
  name,
  initial: name[0],
  headline,
  badges: [{ text: "Podium ×3" }, { text: "First win" }],
  points: 14,
  best: { place: "1st", session: "Demo Arena 5v5" },
  photo_url: null,
});

describe("the evening's stories on the screen", () => {
  it("spotlights one player card at a time, its headline above it", () => {
    const spotlights = { title: "Spotlight", cards: [card("Kestrel", "3 podiums in a row"), card("Pike", "First win ever")] }; // prettier-ignore
    const el = drawn("player_spotlight", { spotlights });
    expect(texts(el, ".lanstage-widget__title")).toEqual(["Spotlight"]);
    expect(texts(el, ".lanstage-widget__show-headline")).toEqual(["3 podiums in a row", "First win ever"]); // prettier-ignore
    expect(texts(el, ".lanstage-widget__tourney-name")).toEqual(["Kestrel", "Pike"]);
    expect(texts(el, ".lanstage-widget__tourney-initial")).toEqual(["K", "P"]);
    expect(texts(el, ".lanstage-widget__tourney-badges li").slice(0, 2)).toEqual(["Podium ×3", "First win"]); // prettier-ignore
    dealFinalists(el, DEAL_MS);
    const on = el.querySelectorAll(".lanstage-widget__show-deal.lanstage-is-on");
    expect(on).toHaveLength(1);
    expect(texts(on[0] as Element, ".lanstage-widget__tourney-name")).toEqual(["Pike"]);
  });

  it("puts a stat's number first, then who and where", () => {
    const stat_highlights = { title: "Tonight's numbers", cards: [{ stat: "kills", title: "Most kills tonight", name: "Nova", initial: "N", value: 24, text: "24 kills", session: "Demo Arena 5v5" }] }; // prettier-ignore
    const el = drawn("stat_highlight", { stat_highlights });
    expect(texts(el, ".lanstage-widget__show-kicker")).toEqual(["Most kills tonight"]);
    expect(texts(el, ".lanstage-widget__show-value")).toEqual(["24 kills"]);
    expect(texts(el, ".lanstage-widget__show-who")).toEqual(["N Nova"]);
    expect(texts(el, ".lanstage-widget__show-session")).toEqual(["Demo Arena 5v5"]);
  });

  it("sets the two rivals face to face with their wins", () => {
    const rivalry = { title: "Rivalry", a: { name: "Kestrel", initial: "K", wins: 2 }, b: { name: "Juno", initial: "J", wins: 2 }, played: 4, text: "2–2 tonight" }; // prettier-ignore
    const el = drawn("rivalry", { rivalry });
    expect(texts(el, ".lanstage-widget__show-rival")).toEqual(["K Kestrel 2", "J Juno 2"]);
    expect(texts(el, ".lanstage-widget__show-vs")).toEqual(["vs"]);
    expect(texts(el, ".lanstage-widget__show-line")).toEqual(["2–2 tonight"]);
    // A Finnish screen sets an en dash between them, as the hub's Finnish cards (#1606).
    setLanguage("fi");
    try {
      expect(texts(drawn("rivalry", { rivalry }), ".lanstage-widget__show-vs")).toEqual(["–"]);
    } finally {
      setLanguage("en");
    }
  });

  it("shows the climber's places gained and the move", () => {
    const climber = { title: "Biggest climber", name: "Pike", initial: "P", before: 9, after: 4, delta: 5, points: 9, text: "9th → 4th tonight" }; // prettier-ignore
    const el = drawn("climber", { climber });
    expect(texts(el, ".lanstage-widget__show-value")).toEqual(["5"]);
    // The places gained carry the drawn trend marker (#1088), never a ▲ glyph.
    expect(
      el.querySelector(".lanstage-widget__show-value .lanstage-widget__trend--up"),
    ).not.toBeNull();
    expect(texts(el, ".lanstage-widget__show-who")).toEqual(["P Pike"]);
    expect(texts(el, ".lanstage-widget__show-line")).toEqual(["9th → 4th tonight"]);
  });

  it("recaps the session: its podium, its awards and its best stat", () => {
    const recap = {
      title: "Recap",
      session: { id: "ts_2", name: "Demo Arena 5v5" },
      winner: "Nova",
      podium: [
        { place: "1st", name: "Nova", initial: "N", points: 4 },
        { place: "2nd", name: "Juno", initial: "J", points: 3 },
      ],
      awards: [{ text: "MVP · Nova +2" }],
      stat: { text: "Most kills: Nova · 24" },
    };
    const el = drawn("session_recap", { recap });
    expect(texts(el, ".lanstage-widget__show-session")).toEqual(["Demo Arena 5v5"]);
    expect(texts(el, ".lanstage-widget__show-podium li")).toEqual(["1st N Nova 4", "2nd J Juno 3"]);
    expect(texts(el, ".lanstage-widget__show-awards li")).toEqual(["MVP · Nova +2", "Most kills: Nova · 24"]); // prettier-ignore
  });

  it("deals the best moments beside the tournament's photo", () => {
    const best_moments = {
      title: "Best moments",
      photo_url: "/api/tournament/photos/ph_1",
      moments: [
        { kicker: "Demo Arena 5v5", headline: "Nova takes 1st", name: "Nova", initial: "N" },
        { kicker: "Demo Arena 5v5", headline: "MVP +2", name: "Nova", initial: "N" },
      ],
    };
    const el = drawn("best_moments", { best_moments });
    expect(el.querySelector(".lanstage-widget__show-photo")?.getAttribute("src")).toBe("/api/tournament/photos/ph_1"); // prettier-ignore
    expect(texts(el, ".lanstage-widget__show-deal .lanstage-widget__show-value")).toEqual(["Nova takes 1st", "MVP +2"]); // prettier-ignore
    dealFinalists(el, 0);
    expect(el.querySelectorAll(".lanstage-widget__show-deal.lanstage-is-on")).toHaveLength(1);
    const plain = drawn("best_moments", { best_moments: { ...best_moments, photo_url: null } });
    expect(plain.querySelector(".lanstage-widget__show-photo")).toBeNull();
  });

  it("says a winner's name once, the avatar beside the result; other moments keep who (#1666)", () => {
    const best_moments = {
      title: "Best moments",
      photo_url: null,
      moments: [
        { kind: "winner", kicker: "Demo Arena 5v5", headline: "Nova takes 1st", name: "Nova", initial: "N" }, // prettier-ignore
        { kind: "award", kicker: "Demo Arena 5v5", headline: "MVP +2", name: "Kestrel", initial: "K" }, // prettier-ignore
      ],
    };
    const deals = (el: Element) => [...el.querySelectorAll(".lanstage-widget__show-deal")];
    const [won, award] = deals(drawn("best_moments", { best_moments }));
    expect(texts(won as Element, ".lanstage-widget__show-value")).toEqual(["N Nova takes 1st"]);
    expect(won?.querySelector(".lanstage-widget__show-value .lanstage-widget__show-avatar")).not.toBeNull(); // prettier-ignore
    expect(won?.querySelector(".lanstage-widget__show-who")).toBeNull();
    expect(texts(award as Element, ".lanstage-widget__show-value")).toEqual(["MVP +2"]);
    expect(texts(award as Element, ".lanstage-widget__show-who")).toEqual(["K Kestrel"]);
    setLanguage("fi");
    try {
      const view = showFields("best_moments", { ...BASE, best_moments }, words("fi")) ?? {};
      const fi = drawWidget("best_moments", null, { qr: null, stale: false, empty: false, ...view }, []); // prettier-ignore
      const [voitti] = deals(fi);
      expect(texts(voitti as Element, ".lanstage-widget__show-value")).toEqual(["N Nova voitti"]);
      expect(voitti?.querySelector(".lanstage-widget__show-who")).toBeNull();
    } finally {
      setLanguage("en");
    }
  });

  it("draws a Finnish event's stories in Finnish: the stat's words around its number (#1648)", () => {
    setLanguage("fi");
    try {
      const fi = (type: string, over: Partial<TourneyFeed>) =>
        drawWidget(type, null, { qr: null, stale: false, empty: false, ...(showFields(type, { ...BASE, ...over }, words("fi")) ?? {}) }, []); // prettier-ignore
      const stat_highlights = { title: "Tonight's numbers", cards: [{ stat: "score", title: "Highest score tonight", name: "Nova", initial: "N", value: 3120, text: "3120 score", session: "Demo Arena 5v5" }, { stat: "kills", title: "Most kills tonight", name: "Nova", initial: "N", value: 1, text: "1 kills", session: "Demo Arena 5v5" }] }; // prettier-ignore
      const stats = fi("stat_highlight", { stat_highlights });
      expect(texts(stats, ".lanstage-widget__title")).toEqual(["Illan luvut"]);
      expect(texts(stats, ".lanstage-widget__show-kicker")).toEqual(["Illan paras tulos", "Illan eniten tappoja"]); // prettier-ignore
      expect(texts(stats, ".lanstage-widget__show-value")).toEqual(["tulos 3120", "1 tappo"]);
      expect(texts(stats, ".lanstage-widget__show-value strong")).toEqual(["3120", "1"]);
      const spotlights = { title: "Spotlight", cards: [{ ...card("Pike", "First win ever"), points: 1, headline_kind: "first_win", headline_n: null }] }; // prettier-ignore
      const spot = fi("player_spotlight", { spotlights });
      expect(texts(spot, ".lanstage-widget__show-headline")).toEqual(["Ensimmäinen voitto koskaan"]); // prettier-ignore
      expect(texts(spot, ".lanstage-widget__tourney-points")).toEqual(["1 kauden piste"]);
    } finally {
      setLanguage("en");
    }
  });
});
