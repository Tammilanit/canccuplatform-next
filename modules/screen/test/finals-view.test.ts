/**
 * Finals' view-models (#1730): the small box's fields and the tag beside the clock in English and
 * Finnish, the tag after the food and quiet hours chips, and nothing the hall may not see.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { finalsModel } from "../src/compose/finals.js";
import type { FinalsRead } from "../src/compose/finals.js";
import { finalsFields, finalsTag } from "../src/compose/finals-view.js";
import { headerChips } from "../src/compose/chips.js";
import { viewOf } from "../src/compose/widgets.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { POOL_TYPES } from "../src/compose/pool.js";
import { words } from "../src/compose/words.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("fixtures/finals-formats.json", import.meta.url), "utf8"),
) as { formats: Record<string, FinalsRead[]>; stages: Record<string, FinalsRead> };

const NOW = Date.parse("2027-01-02T18:00:00Z");
const EN = words("en");
const FI = words("fi");

function read(base: FinalsRead, patch: Partial<FinalsRead["season"]> = {}): FinalsRead {
  const r = structuredClone(base);
  r.season = { ...r.season, ...patch };
  if (r.season.state === "finished") r.season.finished_at = new Date(NOW - 3600_000).toISOString();
  return { ...r, last_activity_at: new Date(NOW - 60_000).toISOString() };
}
const model = (r: FinalsRead) => finalsModel(r, NOW);
const stage = (name: string, patch: Partial<FinalsRead["season"]> = {}) =>
  model(read(FIXTURE.stages[name] as FinalsRead, patch));

describe("the small box's view-model", () => {
  it("sign-up: the places left, never negative", () => {
    expect(finalsFields(stage("signup"), EN)).toMatchObject({ state: "signup", kicker: "Mini tourney", signup: { places_text: "7 places left" }, full: null, playing: null, champions: null }); // prettier-ignore
    expect(finalsFields(stage("signup", { signed_up: 23 }), EN)?.signup).toEqual({ places_text: "1 place left" }); // prettier-ignore
    expect(finalsFields(stage("signup", { signed_up: 23 }), FI)?.signup).toEqual({ places_text: "1 paikka jäljellä" }); // prettier-ignore
  });

  it("full: signed up of the places, reserves counted, never a negative number", () => {
    expect(finalsFields(stage("signup", { signed_up: 24 }), EN)?.full).toEqual({ count_text: "24 of 24" }); // prettier-ignore
    expect(finalsFields(stage("signup", { signed_up: 26, capacity: 18 }), FI)?.full).toEqual({ count_text: "26/18" }); // prettier-ignore
  });

  it("being played: the road, the matches spelled out, who is through further on", () => {
    const f = finalsFields(stage("live3"), EN);
    const p = f?.playing as Record<string, unknown>;
    expect(p.title).toBe("Round 2 is being played");
    expect(p.road).toEqual([
      { name: "Sign-up", step: "done", named: true },
      { name: "Round 1", step: "done", named: true },
      { name: "Round 2", step: "now", named: true },
      { name: "Semi", step: "later", named: true },
      { name: "Final", step: "later", named: true },
    ]);
    expect(p.matches).toEqual([
      { label: "Match 3", note: null, teams: [{ name: "Team 3", mark: "through", mark_text: "Win" }, { name: "Team 2", mark: "out", mark_text: null }, { name: "Team 5", mark: "out", mark_text: null }] }, // prettier-ignore
      { label: "Match 4", note: "to play", teams: [{ name: "Team 6", mark: "play", mark_text: null }, { name: "Team 4", mark: "play", mark_text: null }, { name: "Team 8", mark: "play", mark_text: null }] }, // prettier-ignore
    ]);
    // Each name's own spaces do not break: the line wraps only between names.
    expect(p.through).toEqual([{ text: "Semifinal: Team\u00a01, Team\u00a07, Team\u00a03" }]);
    // Sent beside the through line: the box shows it where that line has no room (finals.css).
    expect(p.legend).toEqual({ gold: "Gold: through.", white: "White: plays again" });
  });

  type Playing = { title: string; road: { name: string }[]; through: { text: string }[]; matches: { label: string; note: string | null }[] }; // prettier-ignore
  const playing = (r: FinalsRead, say: typeof EN) => finalsFields(model(read(r)), say)?.playing as Playing; // prettier-ignore

  /** The read with `live` on every open match, as the bot says it from the voice rooms (#1731). */
  const withLive = (r: FinalsRead, live: boolean): FinalsRead => {
    const out = structuredClone(r);
    for (const round of out.rounds) for (const m of round.matches) if (m.status === "open") m.live = live; // prettier-ignore
    return out;
  };

  it("live beside a match its teams are in their voice rooms for, to play beside the others (#1731)", () => {
    const live3 = FIXTURE.stages.live3 as FinalsRead;
    const notes = (r: FinalsRead, say: typeof EN) => playing(r, say).matches.map((m) => [m.label, m.note]); // prettier-ignore
    expect(notes(withLive(live3, true), EN)).toEqual([
      ["Match 3", null],
      ["Match 4", "live"],
    ]);
    expect(notes(withLive(live3, true), FI)).toEqual([["Ottelu 3", null], ["Ottelu 4", "käynnissä"]]); // prettier-ignore
    expect(notes(withLive(live3, false), EN)).toEqual([
      ["Match 3", null],
      ["Match 4", "to play"],
    ]);
    // A decided match is never live, whatever the read says of it.
    const done = structuredClone(live3);
    for (const round of done.rounds) for (const m of round.matches) m.live = true;
    expect(notes(done, EN)).toEqual([
      ["Match 3", null],
      ["Match 4", "live"],
    ]);
    // A series (the best-of-3 final) is live while one of its open games is.
    const final = (FIXTURE.formats.eight as FinalsRead[])[5] as FinalsRead;
    expect(playing(withLive(final, true), EN).matches.map((m) => m.note)).toEqual(["live"]);
    expect(playing(withLive(final, false), EN).matches.map((m) => m.note)).toEqual(["to play"]);
  });

  it("in Finnish: the app's plain round names in the event's words in the heading, the road and the through line", () => {
    const p = finalsFields(stage("live3"), FI)?.playing as Playing;
    expect(p.title).toBe("Kierros 2 on käynnissä");
    expect(p.road.map((s) => s.name)).toEqual(["Ilmoittautuminen", "Kierros 1", "Kierros 2", "Välierä", "Finaali"]); // prettier-ignore
    // Team names stay as the app gives them: the same in Discord and on the website.
    expect(p.through).toEqual([{ text: "Välierä: Team\u00a01, Team\u00a07, Team\u00a03" }]);
    expect(p.matches.map((m) => [m.label, m.note])).toEqual([["Ottelu 3", null], ["Ottelu 4", "pelaamatta"]]); // prettier-ignore
  });

  it("in Finnish: the semi-final and the best-of-3 final, and the final in the through line", () => {
    const eight = FIXTURE.formats.eight as FinalsRead[];
    const semi = playing(eight[4] as FinalsRead, FI);
    expect(semi.title).toBe("Välierä on käynnissä");
    expect(semi.road.map((s) => s.name)).toEqual(["Ilmoittautuminen", "Kierros 1", "Kierros 2", "Välierä", "Finaali"]); // prettier-ignore
    const final = playing(eight[5] as FinalsRead, FI);
    expect(final.title).toBe("Finaali (paras kolmesta) on käynnissä");
    expect(final.road.at(-1)?.name).toBe("Finaali");
    expect(playing((FIXTURE.formats.six as FinalsRead[])[4] as FinalsRead, FI).title).toBe("Finaali on käynnissä"); // prettier-ignore
    expect(playing((FIXTURE.formats.four as FinalsRead[])[1] as FinalsRead, FI).through).toEqual([{ text: "Finaali: Team\u00a01" }]); // prettier-ignore
  });

  it("in Finnish: every other name stays as the app gives it", () => {
    const nine = FIXTURE.formats.nine as FinalsRead[];
    expect(playing(nine[3] as FinalsRead, FI).title).toBe("Second Chance Quick Cash on käynnissä");
    expect(playing(nine[3] as FinalsRead, FI).through).toEqual([{ text: "Cashout: Team\u00a01, Team\u00a02, Team\u00a04, Team\u00a05, Team\u00a07, Team\u00a08" }]); // prettier-ignore
    expect(playing(nine[0] as FinalsRead, FI).road.map((s) => s.name)).toEqual(["Ilmoittautuminen", "Quick Cash", "Second Chance Quick Cash", "Cashout", "Välierä", "Finaali"]); // prettier-ignore
  });

  it("in English: the plain names as the app gives them", () => {
    const eight = FIXTURE.formats.eight as FinalsRead[];
    expect(playing(eight[4] as FinalsRead, EN).title).toBe("Semifinal is being played");
    expect(playing(eight[5] as FinalsRead, EN).title).toBe("Final (Best of 3) is being played");
    expect(playing((FIXTURE.formats.four as FinalsRead[])[1] as FinalsRead, EN).through).toEqual([{ text: "Final: Team\u00a01" }]); // prettier-ignore
  });

  it("the app's own round names stay as it gives them", () => {
    const nine = FIXTURE.formats.nine as FinalsRead[];
    const p = finalsFields(model(read(nine[3] as FinalsRead)), EN)?.playing as { title: string };
    expect(p.title).toBe("Second Chance Quick Cash is being played");
  });

  it("more than five steps (9 and 12 teams): only the present one keeps its words", () => {
    const twelve = FIXTURE.formats.twelve as FinalsRead[];
    const p = finalsFields(model(read(twelve[0] as FinalsRead)), EN)?.playing as { road: { named: boolean; step: string }[] }; // prettier-ignore
    expect(p.road).toHaveLength(7);
    expect(p.road.filter((s) => s.named).map((s) => s.step)).toEqual(["now"]);
  });

  it("three matches, round 1's winners through to round 3: the through line and the legend", () => {
    const twelve = FIXTURE.formats.twelve as FinalsRead[];
    const p = finalsFields(model(read(twelve[2] as FinalsRead)), EN)?.playing as { matches: unknown[]; legend: unknown; through: unknown[] }; // prettier-ignore
    expect(p.matches).toHaveLength(3);
    // Round 1's winners go to round 3, which has no matches: they are named as through.
    expect(p.through).toEqual([
      { text: "Round 3: Team\u00a01, Team\u00a02, Team\u00a05, Team\u00a06" },
    ]);
    expect(p.legend).toEqual({ gold: "Gold: through.", white: "White: plays again" });
    expect(finalsFields(model(read(twelve[2] as FinalsRead)), FI)?.playing).toMatchObject({ legend: { gold: "Kulta: jatkoon.", white: "Valkoinen: pelaa uudelleen" } }); // prettier-ignore
  });

  it("nobody marked yet: no legend", () => {
    const p = finalsFields(stage("start"), EN)?.playing as { legend: string | null };
    expect(p.legend).toBeNull();
  });

  it("a series shows each team's wins", () => {
    const three = FIXTURE.formats.threeqc as FinalsRead[];
    const p = finalsFields(model(read(three[2] as FinalsRead)), EN)?.playing as { matches: { teams: { mark_text: string }[] }[] }; // prettier-ignore
    expect(p.matches[0]?.teams.map((t) => t.mark_text)).toEqual(["1 win", "1 win", "0 wins"]);
  });

  it("champions: the team, its players and the season", () => {
    expect(finalsFields(stage("done"), EN)?.champions).toEqual({ team: "Team 7", players_text: "Routa · Karhu · Majava", season: "Winter Cup" }); // prettier-ignore
  });

  it("a bare number from the app is spelled out: Team 3, Joukkue 3", () => {
    const r = read(FIXTURE.stages.live3 as FinalsRead);
    r.teams = r.teams.map((t) => ({ ...t, name: t.id }));
    const names = (say: typeof EN) => ((finalsFields(model(r), say)?.playing as { matches: { teams: { name: string }[] }[] }).matches[0]?.teams ?? []).map((t) => t.name); // prettier-ignore
    expect(names(EN)).toEqual(["Team 3", "Team 2", "Team 5"]);
    expect(names(FI)).toEqual(["Joukkue 3", "Joukkue 2", "Joukkue 5"]);
  });

  it("nothing: null", () => {
    expect(finalsFields(null, EN)).toBeNull();
  });
});

describe("the tag beside the clock", () => {
  it.each([
    ["signup", {}, "", ["Join: /finals in Discord", "7 places left"]],
    ["signup", { signed_up: 24 }, "Full, waiting to start", null],
    ["start", {}, "Round 1", null],
    ["live3", {}, "Round 2", null],
    ["live5", {}, "Final", null],
    ["done", {}, "Champions: Team 7", null],
  ] as const)("%s %j: %s", (name, patch, text, turns) => {
    const tag = finalsTag(stage(name, patch), EN);
    expect(tag?.label).toBe("The Finals");
    expect(tag?.text).toBe(text);
    expect(tag?.turns?.map((t) => t.text) ?? null).toEqual(turns);
  });

  it("sign-up's join turn has a short form for a header with no room for the long one", () => {
    expect(finalsTag(stage("signup"), EN)?.turns?.[0]).toEqual({ text: "Join: /finals in Discord", short: "Join: /finals" }); // prettier-ignore
    expect(finalsTag(stage("signup"), FI)?.turns?.[0]?.short).toBe("Mukaan: /finals");
  });

  it("the semi-final, and in Finnish", () => {
    const eight = FIXTURE.formats.eight as FinalsRead[];
    expect(finalsTag(model(read(eight[4] as FinalsRead)), EN)?.text).toBe("Semi-final");
    expect(finalsTag(model(read(eight[4] as FinalsRead)), FI)?.text).toBe("Välierä");
    expect(finalsTag(stage("start"), FI)?.text).toBe("Kierros 1");
    expect(finalsTag(stage("signup"), FI)?.turns).toEqual([{ text: "Mukaan: /finals Discordissa", short: "Mukaan: /finals" }, { text: "7 paikkaa jäljellä" }]); // prettier-ignore
  });

  it("never says live", () => {
    for (const steps of Object.values(FIXTURE.formats))
      for (const step of steps) expect(JSON.stringify(finalsTag(model(read(step)), EN))).not.toMatch(/live/i); // prettier-ignore
  });

  it("comes after the food and quiet hours chips, which keep their places", () => {
    const chips = headerChips({
      orders: [{ id: "o1", seq: 2, state: "closed", closes_at: new Date(NOW - 60_000).toISOString(), pizzeria_name: "Demo Pizza" } as never], // prettier-ignore
      items: [{ id: "q", title: "Quiet hours", kind: "quiet_hours", starts_at: new Date(NOW - 60_000).toISOString(), ends_at: new Date(NOW + 3600_000).toISOString(), delay_minutes: 0, location: null, visibility: "public" }], // prettier-ignore
      nowMs: NOW,
      zoneKey: "main",
      time: () => "19:00",
      finals: finalsTag(stage("live3"), EN),
    });
    expect(chips.map((c) => c.kind)).toEqual(["quiet_hours", "food", "finals"]);
    expect(chips[2]).toMatchObject({ label: "The Finals", text: "Round 2", at: "" });
  });
});

describe("nothing the hall may not see", () => {
  it("no lobby code, Discord id, link or left-out name in any view-model", () => {
    const poison = (r: FinalsRead): FinalsRead => {
      const p = structuredClone(r) as FinalsRead & Record<string, unknown>;
      p.leftOut = ["LeftOutPlayer"];
      p.public_url = "https://finals.example.org/s/1";
      (p.season as Record<string, unknown>).link = "https://finals.example.org/join";
      p.teams = p.teams.map((t) => ({ ...t, discord_ids: ["123456789012345678"] }));
      for (const round of p.rounds) for (const m of round.matches) Object.assign(m, { lobbyId: "LOBBY-SECRET-42", reportedBy: ["987654321098765432"] }); // prettier-ignore
      return p;
    };
    const all = [...Object.values(FIXTURE.stages), ...Object.values(FIXTURE.formats).flat()];
    for (const r of all) {
      const m = model(read(poison(r)));
      for (const say of [EN, FI]) {
        const text = JSON.stringify([m, finalsFields(m, say), finalsTag(m, say)]);
        expect(text).not.toMatch(/LOBBY-SECRET|LeftOutPlayer|https?:|\d{17,}/);
      }
    }
  });

  it("sign-up names nobody, whatever the read holds", () => {
    const r = read(FIXTURE.stages.signup as FinalsRead);
    r.teams = [{ id: "1", name: "Team 1", players: ["Someone"] }];
    expect(JSON.stringify(finalsFields(model(r), EN))).not.toContain("Someone");
  });
});

describe("the widget", () => {
  const facts = (finals: ZoneFacts["finals"]): ZoneFacts =>
    ({ now: new Date(NOW), timeZone: "Europe/Helsinki", origin: "https://demo.test", eventName: "Demo", logoUrl: null, agenda: null, venue: null, ticker: { text: null, until: null, source: null }, finals }) as ZoneFacts; // prettier-ignore

  it("is in the pool, and empty while there is no season, so the turns skip it", () => {
    expect(POOL_TYPES).toContain("finals");
    expect(viewOf("finals", {}, facts(null)).empty).toBe(true);
    expect(viewOf("finals", {}, facts(stage("live3"))).empty).toBe(false);
  });

  it("the clock's chips carry the tag", () => {
    const chips = (viewOf("clock", {}, facts(stage("start"))) as unknown as { chips: { kind: string; text: string }[] }).chips; // prettier-ignore
    expect(chips).toEqual([expect.objectContaining({ kind: "finals", text: "Round 1" })]);
    expect((viewOf("clock", {}, facts(null)) as unknown as { chips: unknown[] }).chips).toEqual([]);
  });
});
