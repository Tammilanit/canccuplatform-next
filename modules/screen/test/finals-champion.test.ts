/**
 * The Finals champions on the whole screen (#1724; contracts/screen.md, Finals cards): Moments'
 * `finals_champion` claim names the season, Screen fills it from its own read with the team and
 * its players, and draws it as the tournament's champion is drawn: over the header and the
 * ticker, with the champion's effects and the bar of its hold.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHAMPION_FX } from "../src/compose/arc.js";
import { finalsChampion } from "../src/compose/finals-champion.js";
import { finalsClaim } from "../src/compose/finals-claim.js";
import type { FinalsRead } from "../src/compose/finals.js";
import type { Override } from "../src/compose/claims.js";
import { tourneyClaim } from "../src/compose/tourney.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { words } from "../src/compose/words.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("fixtures/finals-formats.json", import.meta.url), "utf8"),
) as { stages: Record<string, FinalsRead> };
const done = (): FinalsRead => structuredClone(FIXTURE.stages.done as FinalsRead);
const DRAIN = { at: "2027-01-08T18:03:00.000Z", end: "2027-01-08T18:06:00.000Z" };

function claim(content: Record<string, unknown>): Override {
  return {
    id: "ov_champ",
    kind: "block",
    zones: [],
    rank: 65,
    template: "finals_champion",
    content,
    starts_at: "2027-01-08T18:00:00.000Z",
    ends_at: null,
    regions: ["full", "hero"],
    expires_at: "2027-01-08T18:03:00.000Z",
    sound: null,
    steps: null,
    on_end: "resume",
    effect: null,
    hero_min_share: null,
    keep_ticker: false,
    source_module: "moments",
    source_ref: "1",
    covers: [],
    origin: "rule",
  } as Override;
}
const facts = (read: FinalsRead | null, lang: "en" | "fi" = "en") =>
  ({ finalsRead: read, lang, now: new Date("2027-01-08T18:01:00Z") }) as unknown as ZoneFacts;

describe("the champions' view", () => {
  it("names the team, the season and the three players, as drawn", () => {
    const v = finalsChampion(done(), { news: "champions", season: "1" }, words("en"));
    expect(v).toEqual({
      kicker: "Mini tourney",
      team: "Team 7",
      sub: "Champions of Winter Cup",
      players: [{ name: "Routa" }, { name: "Karhu" }, { name: "Majava" }],
    });
  });
  it("in the event's words", () => {
    const v = finalsChampion(done(), { news: "champions", season: "1" }, words("fi"));
    expect(v).toMatchObject({ kicker: "Miniturnaus", sub: "Winter Cup: mestarit" });
  });
  it("a bare team number is a team, as everywhere in Finals", () => {
    const r = done();
    (r.champions as { name: string }).name = "7";
    r.teams = r.teams.map((t) => (t.id === "7" ? { ...t, name: "7" } : t));
    expect(finalsChampion(r, { news: "champions", season: "1" }, words("en"))?.team).toBe("Team 7");
  });
  it("is no longer true for another season, a season not finished, or with Finals off", () => {
    const say = words("en");
    expect(finalsChampion(done(), { news: "champions", season: "2" }, say)).toBeNull();
    expect(finalsChampion({ ...done(), season: { ...done().season, state: "active" } }, { news: "champions", season: "1" }, say)).toBeNull(); // prettier-ignore
    expect(finalsChampion({ ...done(), champions: null }, { news: "champions", season: "1" }, say)).toBeNull(); // prettier-ignore
    expect(finalsChampion(null, { news: "champions", season: "1" }, say)).toBeNull();
  });
});

describe("the claim", () => {
  it("is filled from the read, with the champion's effects and Moments' bar of its hold", () => {
    const o = finalsClaim(claim({ news: "champions", season: "1", drain: DRAIN }), facts(done()));
    expect(o?.content).toMatchObject({
      team: "Team 7",
      drain: DRAIN,
      fx: { kinds: CHAMPION_FX, from: "2027-01-08T18:00:00.000Z" },
    });
    // The small box steps aside while it is drawn: one place for the news.
    expect(o?.covers).toContain("finals");
  });
  it("covers the header and the ticker, as the tournament's champion", () => {
    const o = finalsClaim(claim({ news: "champions", season: "1", drain: DRAIN }), facts(done()));
    expect(o?.keep_ticker).toBe(false);
    expect(o?.keep_header).not.toBe(true);
    const t = tourneyClaim({
      now: new Date("2027-01-08T18:01:00Z"),
      lang: "en",
      tourney: { phase: { kind: "champion", hype: "peak", purpose: "tournament_session", session: { id: "s1" }, since: "2027-01-08T18:00:00Z", until: "2027-01-08T18:10:00Z" } }, // prettier-ignore
    } as unknown as ZoneFacts);
    expect(t).toMatchObject({ keep_ticker: false, keep_header: false, content: { fx: { kinds: CHAMPION_FX } } }); // prettier-ignore
  });
  it("is not drawn once no longer true (Screen reports it unplaced)", () => {
    expect(finalsClaim(claim({ news: "champions", season: "2" }), facts(done()))).toBeNull();
    expect(finalsClaim(claim({ news: "champions", season: "1" }), facts(null))).toBeNull();
  });
  it("copies nothing private: only names the hall may see", () => {
    const r = done() as unknown as Record<string, unknown>;
    const o = finalsClaim(claim({ news: "champions", season: "1" }), facts(r as unknown as FinalsRead)); // prettier-ignore
    expect(JSON.stringify(o?.content)).not.toMatch(/lobby|discord|https?:/i);
  });
});
