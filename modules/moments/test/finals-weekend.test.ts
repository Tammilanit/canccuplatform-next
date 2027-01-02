/**
 * A made-up weekend of the mini tourney (#1723, acceptance): sign-up opens on Friday at 18:00, the
 * champions are known on Saturday at 21:50, eight teams, quiet hours overnight and the event's own
 * tournament in between. Finals has the main spot only for its news: under 15 minutes in all
 * before the final's first game, never in quiet hours or the tournament's window.
 */
import { afterEach, expect, it } from "vitest";
import { DATABASE_URL } from "./helpers.js";
import { READ, REGISTER, finalsWorld, news } from "./finals-kit.js";
import type { FinalsWorld } from "./finals-kit.js";
import { event } from "./fixtures.js";

const run = DATABASE_URL ? it : it.skip;
let fw: FinalsWorld | undefined;
const live = (): FinalsWorld => {
  if (fw === undefined) throw new Error("no world");
  return fw;
};
afterEach(async () => {
  await fw?.pool.end();
}, 120_000);

const SEASON = { id: "4", name: "Frost Open", format: "eight", mode: "individual" };
const final = (at: string, game: number, result: string[]) =>
  event(
    "bot.finals.match_decided",
    { season: SEASON, round: { round: 4, name: "Final", format: "bo3" }, match: { id: `2${String(game)}`, slot: 1, game, teams: ["1", "5"], result } }, // prettier-ignore
    at,
  );

run(
  "Finals has the main spot only for its news, under 15 minutes before the final",
  async () => {
    fw = await finalsWorld("2027-01-08T17:59:00Z");
    await fw.item("quiet_hours", "2027-01-09T01:00:00Z", "2027-01-09T09:00:00Z");
    await fw.item("tournament", "2027-01-09T16:00:00Z", "2027-01-09T17:00:00Z");
    const steps: [string, () => ReturnType<typeof news.opened>][] = [
      ["2027-01-08T18:00:00Z", () => news.opened("2027-01-08T18:00:00Z")],
      // Sign-up runs overnight: nothing of it brings the main spot again.
      ["2027-01-09T16:45:00Z", () => news.drawn("2027-01-09T16:45:00Z")],
      ["2027-01-09T17:20:00Z", () => news.decided("2027-01-09T17:20:00Z", "11", 1)],
      ["2027-01-09T17:40:00Z", () => news.decided("2027-01-09T17:40:00Z", "12", 1)],
      ["2027-01-09T18:20:00Z", () => news.decided("2027-01-09T18:20:00Z", "13", 2)],
      ["2027-01-09T18:35:00Z", () => news.decided("2027-01-09T18:35:00Z", "14", 2)],
      ["2027-01-09T19:30:00Z", () => news.decided("2027-01-09T19:30:00Z", "15", 3)],
      ["2027-01-09T20:00:00Z", () => final("2027-01-09T20:00:00Z", 1, ["1", "5"])],
      ["2027-01-09T21:00:00Z", () => final("2027-01-09T21:00:00Z", 2, ["5", "1"])],
      ["2027-01-09T21:50:00Z", () => final("2027-01-09T21:50:00Z", 3, ["1", "5"])],
    ];
    // The final's first game starts when the semi-final is decided and the finalists' card is over.
    const firstGame = Date.parse("2027-01-09T19:45:00Z");
    // The season is in sign-up until its teams are drawn.
    fw.read = REGISTER;
    for (const [at, e] of steps) {
      await fw.until(at);
      if (at !== steps[0]?.[0]) fw.read = READ;
      await fw.deliver(e());
    }
    await fw.until("2027-01-09T23:00:00Z");

    const before = fw.airLog.filter((s) => s.at <= firstGame);
    const minutes = (n: number) => n / 60;
    const onAirBefore = [...new Set(before.map((s) => s.id))].reduce((n, id) => n + (live().onAir.get(id) ?? 0), 0); // prettier-ignore
    expect(minutes(onAirBefore)).toBeLessThan(15);
    expect(minutes(onAirBefore)).toBeGreaterThan(10);
    const inside = (from: string, to: string) =>
      live().airLog.filter((s) => s.at > Date.parse(from) && s.at < Date.parse(to));
    expect(inside("2027-01-09T01:00:00Z", "2027-01-09T09:00:00Z")).toEqual([]);
    expect(inside("2027-01-09T16:00:00Z", "2027-01-09T17:00:00Z")).toEqual([]);
    // Each card came from its news: one per piece of news, none without.
    const cards = await fw.running();
    expect(cards.map((c) => c.content.news)).toEqual([
      "open",
      "drawn",
      ...Array<string>(8).fill("result"),
    ]);
    // The teams drawn in the tournament's window waited 15 minutes and then had their 3.
    expect(inside("2027-01-09T17:00:00Z", "2027-01-09T17:04:00Z").length).toBeGreaterThan(0);
    // Between the pieces of news the main spot is never Finals'.
    expect(inside("2027-01-08T18:05:00Z", "2027-01-09T17:00:00Z")).toEqual([]);
    expect(inside("2027-01-09T19:35:00Z", "2027-01-09T20:00:00Z")).toEqual([]);
  },
  120_000,
);
