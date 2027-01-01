/** The bot's Finals read as Screen keeps it (#1730): read once per half minute, again on news. */
import { describe, expect, it } from "vitest";
import { FINALS_KEEP_MS, finalsMoved, finalsOf, finalsRead } from "../src/compose/finals-read.js";

const SEASON = {
  name: "Winter Cup",
  state: "register",
  format: "eight",
  capacity: 24,
  signed_up: 3,
};
const answer = (signed_up: number) => ({
  finals: { season: { ...SEASON, signed_up }, teams: [], rounds: [], live_round: null, champions: null }, // prettier-ignore
});

function world() {
  let now = 1_000_000;
  const bodies: unknown[] = [];
  const paths: string[] = [];
  const read = finalsRead(
    (path) => {
      paths.push(path);
      return Promise.resolve(bodies.shift() ?? null);
    },
    () => now,
  );
  return { read, bodies, paths, tick: (ms: number) => (now += ms), at: () => now };
}

describe("finalsRead", () => {
  it("reads once, keeps it half a minute, then reads again", async () => {
    const w = world();
    w.bodies.push(answer(3), answer(4));
    expect((await w.read("ev-a"))?.season.signed_up).toBe(3);
    w.tick(10_000);
    expect((await w.read("ev-a"))?.season.signed_up).toBe(3);
    expect(w.paths).toEqual(["/internal/bot/finals?tenant_id=ev-a"]);
    w.tick(25_000);
    expect((await w.read("ev-a"))?.season.signed_up).toBe(4);
  });

  it("a bot.finals.* event makes the next build read again at once", async () => {
    const w = world();
    w.bodies.push(answer(3), answer(9));
    await w.read("ev-b");
    w.tick(1_000);
    finalsMoved("ev-b", w.at());
    expect((await w.read("ev-b"))?.season.signed_up).toBe(9);
  });

  it("the bot's null is an answer: nothing shows", async () => {
    const w = world();
    w.bodies.push(answer(3), { finals: null });
    await w.read("ev-c");
    w.tick(31_000);
    expect(await w.read("ev-c")).toBeNull();
  });

  it("a failed read keeps the last answer a minute, then nothing", async () => {
    const w = world();
    w.bodies.push(answer(5));
    await w.read("ev-d");
    w.tick(31_000);
    expect((await w.read("ev-d"))?.season.signed_up).toBe(5);
    w.tick(FINALS_KEEP_MS + 1);
    expect(await w.read("ev-d")).toBeNull();
  });

  it("an answer that is not the read's shape is no answer", () => {
    expect(finalsOf({ finals: { season: { state: "register" } } })).toBeUndefined();
    expect(finalsOf({ nope: 1 })).toBeUndefined();
    expect(finalsOf({ finals: null })).toBeNull();
    expect(finalsOf(answer(1))?.season.name).toBe("Winter Cup");
  });
});
