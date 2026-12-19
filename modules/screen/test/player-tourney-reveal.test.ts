// @vitest-environment happy-dom
/**
 * The reveal's full frames in the player (#1090; tourney-motion.ts, templates-reveal.ts): the run's
 * frames drawn with their own sections, the clock showing the one it is in, then the recap and the
 * standings as pages, the best clip in the recap's card.
 */
import { describe, expect, it } from "vitest";
import { drawWidget } from "../player/src/widget.js";
import { slideRows, turnFrames, turnPages } from "../player/src/tourney-motion.js";
import { tourneyClaim } from "../src/compose/tourney.js";
import type { ZoneFacts } from "../src/compose/widgets.js";

const NOW = new Date("2026-12-11T21:40:00Z");
const SESSION = {
  id: "ts_3",
  name: "Demo Game Warm-up",
  game: { name: "Demo Game" },
  starts_at: "2026-12-11T21:00:00Z",
  team_size: 1,
  number: 3,
  of: 6,
  tournament: { id: "t_1", name: "Demo Game Cup" },
};
const NAMES = ["Nova", "Pike", "Kestrel", "Juno", "Player Six"];
const REVEAL = {
  sequence: [
    { frame: "winner", seconds: 6 },
    { frame: "places", seconds: 10 },
    { frame: "awards", seconds: 10 },
    { frame: "standings", seconds: 15 },
  ],
  results: NAMES.map((name, i) => ({ rank: i + 1, name, points: [3, 2, 1][i] ?? 1, members: [] })),
  awards: [{ name: "Pike", award: "MVP", points: 1, icon: "star", reason: "24 overtakes, the most", stat: null }], // prettier-ignore
  score: null,
  advances_to: null,
  standings: {
    final_size: 2,
    final_at: null,
    tie: null,
    more: 0,
    rows: NAMES.map((name, i) => ({ rank: i + 1, name, points: 10 - i, before: i === 0 ? 2 : i === 1 ? 1 : i + 1, gained: 1, awards: name === "Pike" ? [{ icon: "star", name: "MVP", fresh: true }] : [] })), // prettier-ignore
  },
  recap: {
    stat: null,
    clip: { url: "/api/tournament/footage/ft_1/file", name: "Juno", muted: true },
  },
};

function drawn(seconds: number, reveal: Record<string, unknown> = REVEAL): HTMLElement {
  const facts = {
    now: new Date(NOW.getTime() + seconds * 1000),
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    tourney: {
      phase: { kind: "reveal", hype: "after", purpose: "tournament_session", session: SESSION, since: NOW.toISOString(), ...reveal }, // prettier-ignore
      bracket: null,
      leaderboard: null,
      progress: null,
      finalists: null,
      changes_at: null,
    },
  } as ZoneFacts;
  const claim = tourneyClaim(facts);
  if (claim === null) throw new Error("no claim");
  return drawWidget("tournament", null, { qr: null, stale: false, empty: false, ...claim.content }, []); // prettier-ignore
}
const texts = (el: ParentNode, sel: string) => [...el.querySelectorAll(sel)].map((n) => n.textContent.trim()); // prettier-ignore

describe("the reveal's frames in the player (#1090)", () => {
  it("draws each frame of the run and shows the one the clock is in", () => {
    const el = drawn(2);
    const frames = [...el.querySelectorAll(".lanstage-widget__tr-frame")];
    expect(frames.map((f) => [...f.classList].find((c) => c.startsWith("lanstage-widget__tr-frame--")))).toEqual([
      "lanstage-widget__tr-frame--winner",
      "lanstage-widget__tr-frame--places",
      "lanstage-widget__tr-frame--awards",
      "lanstage-widget__tr-frame--standings",
    ]); // prettier-ignore
    expect(texts(el, ".lanstage-widget__tr-winner .lanstage-widget__tr-name")).toEqual(["Nova"]);
    expect(texts(el, ".lanstage-widget__tr-line")).toEqual(["then 2nd Pike · 3rd Kestrel · and 2 who took part"]); // prettier-ignore
    // No cup line over the frames: each frame has its own kicker.
    expect(el.querySelector(".lanstage-widget__tourney-over")).toBeNull();
    const on = () =>
      texts(el, ".lanstage-widget__tr-frame.lanstage-is-on .lanstage-widget__tr-kicker");
    turnFrames(el, NOW.getTime() + 2000);
    expect(on()).toEqual(["Demo Game Warm-up · result"]);
    turnFrames(el, NOW.getTime() + 20_000);
    expect(on()).toEqual(["Demo Game Warm-up · award"]);
    // Past the run, the last frame holds until the zone is built again.
    turnFrames(el, NOW.getTime() + 60_000);
    expect(el.querySelector(".lanstage-is-on .lanstage-widget__tr-board-title")?.textContent).toBe("The cup"); // prettier-ignore
  });

  it("draws a solo 1v1 match's score and where its winner goes", () => {
    const match = { ...REVEAL, results: REVEAL.results.slice(0, 2).map((r) => ({ ...r, points: null })), score: { winner: 2, other: 1 }, advances_to: "the final" }; // prettier-ignore
    const el = drawn(2, match);
    const winner = el.querySelector(".lanstage-widget__tr-frame--winner") as HTMLElement;
    expect(texts(winner, ".lanstage-widget__tr-slam .lanstage-widget__tr-score")).toEqual([
      "2 – 1",
    ]);
    expect(texts(winner, ".lanstage-widget__tr-line")).toEqual(["→ the final"]);
  });

  it("draws the award with its icon, and the standings with the move, the mark and the cut", () => {
    const el = drawn(2);
    expect(el.querySelector(".lanstage-widget__tr-award-one--star .lanstage-widget__tr-medallion--star")).not.toBeNull(); // prettier-ignore
    expect(texts(el, ".lanstage-widget__tr-award-reason")).toEqual(["24 overtakes, the most"]);
    const rows = [...el.querySelectorAll(".lanstage-widget__tr-board .lanstage-widget__tr-row")];
    expect(rows[0]?.querySelector(".lanstage-widget__move--up")?.textContent).toBe("1");
    expect(rows[1]?.querySelector(".lanstage-widget__tr-mark--star.lanstage-widget__tr-mark--fresh")).not.toBeNull(); // prettier-ignore
    expect(texts(el, ".lanstage-widget__tr-board .lanstage-widget__tr-cut")).toEqual([
      "The cut · top 2",
    ]);
    expect(rows[2]?.querySelector(".lanstage-widget__tr-cut")).not.toBeNull();
    // No change is a "–" (08t3); only two rows moved, so each says where it was.
    expect(rows[3]?.querySelector(".lanstage-widget__move--flat")?.textContent).toBe("–");
    expect(texts(el, ".lanstage-widget__tr-board .lanstage-widget__tr-was")).toEqual(["was 2nd", "was 1st", "", "", ""]); // prettier-ignore
    expect(el.querySelector(".lanstage-widget__tr-line-strong")?.textContent).toBe("2nd Pike · 3rd Kestrel"); // prettier-ignore
  });

  it("slides each moved standings row from its row in the old order, across the columns too", () => {
    // Player Six drops from 1st to 5th, and the rest each climb one.
    const before = [2, 3, 4, 5, 1];
    const rows = REVEAL.standings.rows.map((r, i) => ({ ...r, before: before[i] }));
    const el = drawn(30, { ...REVEAL, standings: { ...REVEAL.standings, rows } });
    const board = [...el.querySelectorAll<HTMLElement>(".lanstage-widget__tr-board .lanstage-widget__tr-row")]; // prettier-ignore
    // Two columns of three and two: each row's place at rest in the frame's units.
    board.forEach((row, i) => {
      const place = { offsetLeft: i < 3 ? 0 : 600, offsetTop: (i % 3) * 100, offsetWidth: 500, offsetHeight: 80, offsetParent: null }; // prettier-ignore
      for (const [k, v] of Object.entries(place)) Object.defineProperty(row, k, { value: v });
    });
    const slid = () => board.map((r) => [r.style.getPropertyValue("--lanstage-tr-dx"), r.style.getPropertyValue("--lanstage-tr-dy")]); // prettier-ignore
    // Not on yet, or on but not on the page yet: nothing measured.
    const none = () => slid().flat().every((v) => v === ""); // prettier-ignore
    turnFrames(el, NOW.getTime() + 2000);
    slideRows(el);
    expect(none()).toBe(true);
    turnFrames(el, NOW.getTime() + 30_000);
    slideRows(el, false);
    expect(none()).toBe(true);
    document.body.append(el);
    slideRows(el);
    expect(slid()).toEqual([
      ["0px", "100px"], // Nova, now 1st, was 2nd: one row down
      ["0px", "100px"],
      ["600px", "-200px"], // Kestrel, now 3rd, was 4th: the other column's first row
      ["0px", "100px"],
      ["-600px", "-100px"], // Player Six, now 5th, was 1st
    ]);
  });

  it("after the run draws the recap with its clip and the standings as pages", () => {
    const el = drawn(45);
    expect(el.querySelector(".lanstage-widget__tr-seq")).toBeNull();
    expect([...el.querySelectorAll(".lanstage-widget__tw-page")].map((p) => p.className)).toEqual([
      "lanstage-widget__tw-page lanstage-widget__tw-page--recap",
      "lanstage-widget__tw-page lanstage-widget__tw-page--standings",
    ]);
    expect(el.querySelector(".lanstage-widget__tr-clip video")).not.toBeNull();
    expect(texts(el, ".lanstage-widget__tr-standings-cup")).toEqual(["Demo Game Cup"]);
  });

  it("turns the pages from the run's end: the recap first, from its start", () => {
    const el = drawn(45);
    const on = (s: number) => {
      turnPages(el, NOW.getTime() + s * 1000);
      const page = el.querySelector<HTMLElement>(".lanstage-widget__tw-page.lanstage-is-on");
      return [[...(page?.classList ?? [])].find((c) => c.includes("--"))?.split("--")[1], Number(page?.style.getPropertyValue("--lanstage-tw-progress"))]; // prettier-ignore
    };
    // The run is 41 s; the recap holds 20 s, the standings 15 s.
    expect(on(41)).toEqual(["recap", 0]);
    expect(on(51)).toEqual(["recap", 0.5]);
    expect(on(61)).toEqual(["standings", 0]);
    expect(on(76)).toEqual(["recap", 0]);
  });
});
