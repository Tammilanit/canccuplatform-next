/**
 * Finals' news cards (#1723; contracts/screen.md, Finals cards): Moments' `finals_card` claim
 * names the news, Screen fills it from its own read. One test per row of the issue's table, every
 * format of the fixtures after every result, and nothing private in any card.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { finalsCard } from "../src/compose/finals-card.js";
import { finalsClaim } from "../src/compose/finals-claim.js";
import type { FinalsRead } from "../src/compose/finals.js";
import { isSeries, kindOf } from "../src/compose/finals.js";
import { words } from "../src/compose/words.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("fixtures/finals-formats.json", import.meta.url), "utf8"),
) as { formats: Record<string, FinalsRead[]>; stages: Record<string, FinalsRead> };
const say = words("en");
const eight = FIXTURE.formats.eight as FinalsRead[];
const at = (r: FinalsRead | undefined): FinalsRead => structuredClone(r as FinalsRead);
const card = (r: FinalsRead, content: Record<string, unknown>, lang: "en" | "fi" = "en") =>
  finalsCard(r, { season: r.season.id, ...content }, words(lang));

/** The match a snapshot decided that the one before had open: the news of that step. */
function decided(before: FinalsRead, after: FinalsRead) {
  for (const round of after.rounds) {
    for (const m of round.matches) {
      const was = before.rounds.find((x) => x.round === round.round)?.matches.find((x) => x.id === m.id); // prettier-ignore
      if (m.result !== null && (was === undefined || was.result === null)) return { round, m };
    }
  }
  return null;
}

describe("a new season opens for sign-up", () => {
  it("says how to join and the places left", () => {
    const r = at(FIXTURE.stages.signup);
    const v = card(r, { news: "open" });
    expect(v).toMatchObject({
      kind: "open",
      chip: "Sign-up open",
      open: { title: r.season.name },
    });
    expect((v?.open as { places_text: string }).places_text).toMatch(/places? left$/);
    expect(v?.open).toMatchObject({ signed_up: String(r.season.signed_up), capacity: String(r.season.capacity) }); // prettier-ignore
  });
  it("is no longer true once the season started, or for another season", () => {
    expect(card(at(FIXTURE.stages.start), { news: "open" })).toBeNull();
    expect(finalsCard(at(FIXTURE.stages.signup), { news: "open", season: "999" }, say)).toBeNull();
    expect(finalsCard(null, { news: "open", season: "4" }, say)).toBeNull();
  });
});

describe("the teams are drawn", () => {
  it("shows round 1's matches with their teams and players", () => {
    const r = at(eight[0]);
    const v = card(r, { news: "drawn" });
    expect(v).toMatchObject({ kind: "drawn", chip: "Round 1", drawn: { title: "The teams are drawn. Find yours", left_out: null } }); // prettier-ignore
    const matches = (v?.drawn as { matches: { label: string; note: string; teams: { name: string; players_text: string }[] }[] }).matches; // prettier-ignore
    expect(matches.map((m) => m.label)).toEqual(["Match 1", "Match 2"]);
    expect(matches[0]?.note).toBe("Winner to the semi-final");
    // A no-break space before each dot: a wrapped name never starts its line with the dot.
    expect(matches[0]?.teams[0]).toEqual({
      name: "Team 1",
      players_text: "P1a\u00a0· P1b\u00a0· P1c",
    });
  });
  it("says when some did not fit, with no names", () => {
    const r = { ...at(eight[0]), left_out: 2 };
    const v = card(r, { news: "drawn" });
    expect(v?.drawn).toMatchObject({ left_out: "Not everybody fitted this time" });
  });
});

describe("results", () => {
  it("a result with others of its round still to play: who won, where they go, what is left", () => {
    const r = at(eight[1]);
    const v = card(r, { news: "result", round: 1, match: "1" });
    expect(v).toMatchObject({
      kind: "result",
      chip: "New result",
      result: {
        label: "Match 1",
        round: "Round 1",
        winner: { name: "Team 1 wins", players_text: "P1a\u00a0· P1b\u00a0· P1c" },
        where: "Through to the semi-final",
        still: "Match 2 is still to play",
      },
    });
  });
  it("a round's last result: the round's results beside the next round's teams", () => {
    const r = at(eight[2]);
    const v = card(r, { news: "result", round: 1, match: "2" });
    expect(v).toMatchObject({ kind: "round_done", chip: "Round 2", round_done: { done: "Round 1 is done", next: "Next: Round 2" } }); // prettier-ignore
    const rd = v?.round_done as { results: { label: string; teams: { mark: string }[] }[]; matches: { label: string; teams: { players_text: string }[] }[] }; // prettier-ignore
    // Each list under its match's label, so a page of them says which matches it shows.
    expect(rd.results.map((m) => m.label)).toEqual(
      rd.results.map((_, i) => `Match ${String(i + 1)}`),
    );
    expect(rd.matches.every((m) => /^Match \d$/.test(m.label))).toBe(true);
    const marks = rd.results.flatMap((m) => m.teams.map((t) => t.mark));
    expect(marks.filter((m) => m === "through")).toHaveLength(2);
    expect(marks.filter((m) => m === "again")).toHaveLength(6);
    expect(rd.matches).toHaveLength(2);
    expect(rd.matches[0]?.teams[0]?.players_text).toMatch(/\u00a0· /);
  });
  it("the semi-final's result: the finalists", () => {
    const v = card(at(eight[5]), { news: "result", round: 3, match: "5" });
    expect(v).toMatchObject({ kind: "finalists", chip: "Semi-final done", finalists: { title: "The finalists" } }); // prettier-ignore
    expect((v?.finalists as { teams: unknown[] }).teams).toHaveLength(2);
  });
  it("a game of the final: the wins so far, then who won it", () => {
    const r = at(eight[6]);
    const game = r.rounds[3]?.matches[0];
    const v = card(r, { news: "result", round: 4, match: game?.id });
    expect(v).toMatchObject({ kind: "series", chip: "Final", series: { sub: "Game 2 next" } });
    expect((v?.series as { teams: { wins: string }[] }).teams.map((t) => t.wins).sort()).toEqual(["0", "1"]); // prettier-ignore
    const done = at(eight[7]);
    const last = done.rounds[3]?.matches.at(-1);
    const end = card(done, { news: "result", round: 4, match: last?.id });
    expect((end?.series as { sub: string }).sub).toMatch(/ wins the final$/);
  });
  it("an undone result is no longer true", () => {
    expect(card(at(eight[0]), { news: "result", round: 1, match: "1" })).toBeNull();
  });
  it("in Finnish", () => {
    const v = card(at(eight[1]), { news: "result", round: 1, match: "1" }, "fi");
    expect(v?.chip).toBe("Uusi tulos");
    expect((v?.result as { where: string }).where).toBe("Jatkoon: välierä");
  });
});

describe("every format from the fixtures gives a right card after every result", () => {
  for (const [format, steps] of Object.entries(FIXTURE.formats)) {
    it(format, () => {
      for (let i = 1; i < steps.length; i += 1) {
        const r = at(steps[i]);
        const news = decided(at(steps[i - 1]), r);
        expect(news, `${format} step ${String(i)}`).not.toBeNull();
        if (news === null) continue;
        const v = card(r, { news: "result", round: news.round.round, match: news.m.id });
        const done = news.round.matches.every((m) => m.result !== null);
        const live = r.rounds.find((x) => x.round === r.live_round);
        const want = isSeries(r, news.round) ? "series" : !done ? "result" : live !== undefined && kindOf(r, live) === "final" ? "finalists" : "round_done"; // prettier-ignore
        expect(v?.kind, `${format} step ${String(i)}`).toBe(want);
        const winner = r.teams.find((t) => t.id === news.m.result?.[0])?.name ?? "";
        expect(JSON.stringify(v), `${format} step ${String(i)}`).toContain(winner);
      }
    });
  }
});

it("no lobby code, Discord id, link or left-out name in any card", () => {
  const leak = (r: FinalsRead): FinalsRead => {
    const out = structuredClone(r) as FinalsRead & Record<string, unknown>;
    out.leftOut = ["Hidden Player"];
    out.link = "https://finals.example.org/join";
    for (const round of out.rounds)
      for (const m of round.matches) Object.assign(m, { lobbyId: "LOBBY-7731", discord_user_id: "112233445566778899" }); // prettier-ignore
    for (const t of out.teams)
      Object.assign(t, { discord: "112233445566778899", url: "https://x.test" });
    return out;
  };
  const views = [card(leak(at(FIXTURE.stages.signup)), { news: "open" }), card(leak(at(eight[0])), { news: "drawn" })]; // prettier-ignore
  for (let i = 1; i < eight.length; i += 1) {
    const r = leak(at(eight[i]));
    const news = decided(at(eight[i - 1]), r);
    views.push(card(r, { news: "result", round: news?.round.round, match: news?.m.id }));
  }
  const text = JSON.stringify(views);
  for (const secret of ["LOBBY-7731", "112233445566778899", "https://", "Hidden Player"])
    expect(text).not.toContain(secret);
  expect(views.every((v) => v !== null)).toBe(true);
});

describe("the claim", () => {
  const claim = (content: Record<string, unknown>) =>
    ({ id: "o1", template: "finals_card", content, covers: [] }) as unknown as Parameters<typeof finalsClaim>[0]; // prettier-ignore
  it("is filled from Screen's read and covers the small box while drawn", () => {
    const r = at(eight[1]);
    const o = finalsClaim(claim({ news: "result", season: "4", round: 1, match: "1" }), { finalsRead: r, lang: "en" } as never); // prettier-ignore
    expect(o?.covers).toEqual(["finals"]);
    expect(o?.content).toMatchObject({ kind: "result", news: "result" });
  });
  it("is not drawn once it is no longer true", () => {
    const facts = { finalsRead: at(eight[0]), lang: "en" } as never;
    expect(finalsClaim(claim({ news: "result", season: "4", round: 1, match: "1" }), facts)).toBeNull(); // prettier-ignore
    expect(finalsClaim(claim({ news: "open", season: "4" }), { finalsRead: null, lang: "en" } as never)).toBeNull(); // prettier-ignore
  });
});

describe("the semi-final's name", () => {
  // The bot's "Semifinal" in the card's words as its gold tab says it (#1744): the round done's
  // next round and its tab, the finalists' tab.
  it("says Semi-final in every English card of every format", () => {
    const all = Object.values(FIXTURE.formats)
      .flatMap((steps) =>
        steps.slice(1).map((r, i) => {
          const d = decided(steps[i] as FinalsRead, r);
          return d === null ? "" : JSON.stringify(card(at(r), { news: "result", round: d.round.round, match: d.m.id })); // prettier-ignore
        }),
      )
      .join("\n");
    expect(all).not.toMatch(/semifinal/i);
    expect(all).toContain('"chip":"Semi-final"');
    expect(all).toContain("Semi-final done");
  });
});
