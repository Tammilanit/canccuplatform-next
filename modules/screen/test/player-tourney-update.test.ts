// @vitest-environment happy-dom
/**
 * A tournament update on a screen stays quiet (#1183, the lead's motion reel of PR #1220, clips
 * 18, 19 and 25): a phase's number rolls from its old value to the new one rather than counting up
 * from 0 again, the countdown's tracing border runs on, and the finalist deal counts its 10 s from
 * when the deck first showed, so the first card holds as long as the others.
 */
import { afterEach, describe, expect, it } from "vitest";
import { drawWidget } from "../player/src/widget.js";
import { refillSlot } from "../player/src/slots.js";
import { NEW, patchChildren } from "../player/src/patch-tree.js";
import { DEAL_MS, countUps, dealFinalists } from "../player/src/tourney-motion.js";
import { tourneyClaim } from "../src/compose/tourney.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const SESSION = {
  id: "ts_1",
  name: "Demo Arena 5v5",
  game: { name: "Demo Game" },
  starts_at: "2026-11-21T17:00:00Z",
  tournament: { id: "t_1", name: "Demo Game Cup" },
};

function facts(phase: Record<string, unknown>): ZoneFacts {
  return {
    now: new Date("2026-11-21T16:55:00Z"),
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    tourney: {
      phase: { kind: "lobby", hype: "live", purpose: "tournament_session", session: SESSION, ...phase }, // prettier-ignore
      bracket: null,
      leaderboard: null,
      progress: null,
      finalists: null,
      changes_at: null,
    },
  };
}

function drawn(phase: Record<string, unknown>): HTMLElement {
  const claim = tourneyClaim(facts(phase));
  if (claim === null) throw new Error("no claim");
  const el = drawWidget("tournament", null, { qr: null, stale: false, empty: false, ...claim.content }, []); // prettier-ignore
  el.classList.add("lanstage-is-active");
  return el;
}

const people = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ name: `Player ${String(i)}` }));
const lobby = (here: number) => ({ kind: "lobby", present: people(here), missing: people(2) });
const signUp = (count: number) => ({ kind: "last_call", closes_at: "2026-11-21T18:00:00Z", registered_count: count, places: 16, join_path: "/tournament/", already_in: [], already_more: 0 }); // prettier-ignore
const count = (el: HTMLElement) =>
  el.querySelector<HTMLElement>(".lanstage-widget__tw-big-line .lanstage-widget__tourney-count");

afterEach(() => {
  document.body.replaceChildren();
});

describe("a tournament update in place", () => {
  for (const [name, at, next] of [
    ["a sign-up", signUp(9), signUp(10)],
    ["one more here in the lobby", lobby(8), lobby(9)],
  ] as const) {
    it(`gives the new number at once on ${name}, never a count-up from 0 again`, () => {
      const slot = drawn(at);
      document.body.append(slot);
      countUps(slot, false);
      // The phase's entrance counts up from 0.
      expect(count(slot)?.textContent).toBe("0");
      refillSlot(slot, drawn(next));
      countUps(slot, false);
      // The motion layer rolls the changed number (motion.ts), as Right now's.
      const want = String(name === "a sign-up" ? 10 : 9);
      expect(count(slot)?.textContent).toBe(want);
      expect(count(slot)?.dataset.lanstageCounted).toBe(want);
    });
  }

  it("never counts up from 0 again on a second update while the first one's number still rolls", () => {
    const slot = drawn(signUp(9));
    document.body.append(slot);
    countUps(slot, true);
    refillSlot(slot, drawn(signUp(10)));
    countUps(slot, false);
    // The motion layer's roll on the changed number (motion.ts, play) is the screen's, not data.
    count(slot)?.classList.add("lanstage-fx", "lanstage-fx--roll", "lanstage-fx--inline");
    refillSlot(slot, drawn(signUp(11)));
    countUps(slot, false);
    expect(count(slot)?.textContent).toBe("11");
    expect(count(slot)?.dataset.lanstageCounted).toBe("11");
    expect(count(slot)?.classList.contains("lanstage-is-changed")).toBe(false);
  });

  it("counts up again when the phase changes: its entrance", () => {
    const slot = drawn(signUp(9));
    document.body.append(slot);
    countUps(slot, true);
    expect(count(slot)?.dataset.lanstageCounted).toBe("9");
    refillSlot(slot, drawn(lobby(9)));
    expect(count(slot)?.dataset.lanstageCounted).toBeUndefined();
    countUps(slot, false);
    expect(count(slot)?.textContent).toBe("0");
  });

  it("leaves the countdown's tracing border running: the same layer, never drawn again", () => {
    const slot = drawn(lobby(8));
    document.body.append(slot);
    const trace = document.createElement("span");
    trace.className = "lanstage-fx-layer lanstage-fx-layer--trace";
    trace.append(document.createElement("i"));
    slot.append(trace);
    const ring = trace.firstChild;
    refillSlot(slot, drawn(lobby(9)));
    expect(slot.querySelector(":scope > .lanstage-fx-layer--trace")).toBe(trace);
    expect(trace.firstChild).toBe(ring);
    expect(slot.lastElementChild).toBe(trace);
  });
});

describe("a part an update brought", () => {
  const tree = (html: string) => {
    const el = document.createElement("div");
    el.innerHTML = html;
    return el;
  };

  it("stays the same node at the next update, even with no class of its own", () => {
    const slot = tree('<p class="a">A</p>');
    patchChildren(slot, tree('<p class="a">A</p><span>B</span>'));
    const added = slot.querySelector("span");
    expect(added?.classList.contains(NEW)).toBe(true);
    patchChildren(slot, tree('<p class="a">A</p><span>B</span>'));
    expect(slot.querySelector("span")).toBe(added);
  });

  it("keeps its mark, so the look's entrance for the first draw (the team cards' deal) never plays on it", () => {
    const slot = tree("<ul><li>Team 1</li></ul>");
    patchChildren(slot, tree("<ul><li>Team 1</li><li>Team 2</li></ul>"));
    const arrived = slot.querySelectorAll("li")[1];
    patchChildren(slot, tree("<ul><li>Team 1</li><li>Team 2</li></ul>"));
    const [first, second] = slot.querySelectorAll("li");
    expect(second).toBe(arrived);
    expect(first?.classList.contains(NEW)).toBe(false);
    expect(second?.classList.contains(NEW)).toBe(true);
  });
});

describe("the finalist deal", () => {
  const cards = ["Nova", "Kestrel", "Juno"].map((name, i) => ({ name, initial: name[0], badges: [], points: 14 - i, best: null, photo_url: null })); // prettier-ignore
  const finalists = { kind: "finalists", hype: "building", cards };
  const on = (el: HTMLElement) =>
    [...el.querySelectorAll(".lanstage-is-on .lanstage-widget__tourney-deal-place")].map((n) => n.textContent.trim()); // prettier-ignore

  it("gives the first card a whole 10 s, whenever in the clock's slot the deck first shows", () => {
    const slot = drawn(finalists);
    document.body.append(slot);
    // Half of a 10 s slot of the clock gone: the first card still holds its whole 10 s.
    const t0 = DEAL_MS * 7 + DEAL_MS / 2;
    dealFinalists(slot, t0);
    expect(on(slot)).toEqual(["1 of 3"]);
    dealFinalists(slot, t0 + DEAL_MS - 1);
    expect(on(slot)).toEqual(["1 of 3"]);
    dealFinalists(slot, t0 + DEAL_MS);
    expect(on(slot)).toEqual(["2 of 3"]);
    // An update in place keeps the deal where it is.
    refillSlot(slot, drawn(finalists));
    dealFinalists(slot, t0 + 2 * DEAL_MS - 1);
    expect(on(slot)).toEqual(["2 of 3"]);
    dealFinalists(slot, t0 + 3 * DEAL_MS);
    expect(on(slot)).toEqual(["1 of 3"]);
  });

  it("turns each card at the tournament's dwell (#1184)", () => {
    const slot = drawn({ ...finalists, card_seconds: 15 });
    document.body.append(slot);
    dealFinalists(slot, 0);
    dealFinalists(slot, 14_999);
    expect(on(slot)).toEqual(["1 of 3"]);
    dealFinalists(slot, 15_000);
    expect(on(slot)).toEqual(["2 of 3"]);
  });
});
