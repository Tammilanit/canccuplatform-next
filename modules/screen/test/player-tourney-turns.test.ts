// @vitest-environment happy-dom
/**
 * The live cycle's page turns across the evening's footage slots (#1089, q7; tourney-motion.ts):
 * while footage rotates the footage page keeps its turn, so the round never changes length, and a
 * slot's item shows once, in full, on the first turn wholly inside its slot.
 */
import { afterEach, describe, expect, it } from "vitest";
import { setTimes } from "../player/src/times.js";
import { drawWidget } from "../player/src/widget.js";
import { turnPages } from "../player/src/tourney-motion.js";
import { tourneyClaim } from "../src/compose/tourney.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const SESSION = {
  id: "ts_1",
  name: "Demo Arena 5v5",
  game: { name: "Demo Game" },
  starts_at: "2026-11-21T17:00:00Z",
  tournament: { id: "t_1", name: "Demo Game Cup" },
};

function drawn(phase: Record<string, unknown>): HTMLElement {
  const facts: ZoneFacts = {
    now: new Date("2026-11-21T17:30:00Z"),
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    tourney: {
      phase: {
        kind: "live",
        hype: "live",
        purpose: "tournament_session",
        session: SESSION,
        ...phase,
      },
      bracket: null,
      leaderboard: null,
      progress: null,
      finalists: null,
      changes_at: null,
    },
  };
  const claim = tourneyClaim(facts);
  if (claim === null) throw new Error("no claim");
  return drawWidget("tournament", null, { qr: null, stale: false, empty: false, ...claim.content }, []); // prettier-ignore
}

afterEach(() => {
  setTimes(undefined);
});

const now_playing = { started_at: "2026-11-21T17:20:00Z", ends_at: null, heat_minutes: null, players: [{ name: "Nova", standing: null }] }; // prettier-ignore
const next_up = [{ at: "2026-11-21T19:00:00Z", approx: false, title: "The cup final", line: null, where: "Demo Game Cup", note: null }]; // prettier-ignore
const iso = (ms: number) => new Date(ms).toISOString();
const footageAt = (since: number) => ({ kind: "photo", url: "/api/tournament/footage/ft_1/file", muted: true, volume: 0, name: "Nova", tagged: [], since: iso(since), until: iso(since + 90_000) }); // prettier-ignore

describe("the live cycle's turns", () => {
  it("keeps the live cycle's clock across footage slots: a slot's item shows once, in full", () => {
    // Now (20 s), the footage's turn (10 s), next up (8 s): 38 s a round, with an item or without.
    const [round, since] = [38_000, 405_000];
    const footage = footageAt(since);
    const base = { mode: "match", now_playing, next_up, called: [], footage_rotates: true };
    const without = drawn({ ...base, footage: null });
    const withItem = drawn({ ...base, footage });
    const on = (el: HTMLElement, at: number) => {
      turnPages(el, at);
      const page = el.querySelector<HTMLElement>(".lanstage-widget__tw-page.lanstage-is-on");
      const kind = page?.className.match(/tw-page--(\w+)/)?.[1];
      return [kind, page?.style.getPropertyValue("--lanstage-tw-progress")];
    };
    for (const el of [without, withItem])
      expect(el.querySelectorAll(".lanstage-widget__tw-page").length).toBe(3);
    // Now playing holds the same 20 s whether the slot has an item or not: nothing re-phases.
    for (const at of [10 * round + 5_000, 11 * round + 15_000])
      expect(on(withItem, at)).toEqual(on(without, at));
    // Before the slot: the footage's turn goes to next up, which holds on (18 s).
    expect(on(withItem, 10 * round + 23_000)).toEqual(["next", String(3_000 / 18_000)]);
    // The first turn inside the slot shows its item for the whole hold.
    for (const s of [0, 9_999])
      expect(on(withItem, 11 * round + 20_000 + s)).toEqual(["footage", String(s / 10_000)]);
    expect(on(withItem, 11 * round + 30_000)).toEqual(["next", "0"]);
    // Once only: the next turn in the same slot goes to next up again.
    expect(on(withItem, 12 * round + 21_000)[0]).toBe("next");
    expect(on(without, 11 * round + 25_000)[0]).toBe("next");
  });

  // Review finding on #1489: at a slow page pace the round outgrew the 90 s slot
  // (contracts/tournament.md, footage), and slots whose turn did not fit never showed their item.
  it("shows every slot's item, in full, at the slowest page pace (#1486)", () => {
    setTimes({ page_seconds: 30 });
    for (let since = 400_000; since < 500_000; since += 1_000) {
      const el = drawn({ mode: "match", now_playing, next_up, called: [], footage_rotates: true, footage: footageAt(since) }); // prettier-ignore
      const page = el.querySelector<HTMLElement>(".lanstage-widget__tw-page--footage");
      let last = -1;
      for (let at = since; at < since + 90_000; at += 250) {
        turnPages(el, at);
        if (page?.classList.contains("lanstage-is-on") === true)
          last = Math.max(last, Number(page.style.getPropertyValue("--lanstage-tw-progress")));
      }
      expect(last, `slot from ${String(since)}`).toBeGreaterThan(0.98);
    }
  });
});
