// Every outcome of a score screen's registration with matches (#1444): each answer matches can give
// (taken, refused by a rule, unreachable, answer lost) at each step (register, decide), from each
// caller of `registerScreen` (the upload, the upload's retry with its key, the uploader's page
// load). One rule for all three callers: the row, the file and the upload's kept answer agree.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DATABASE_URL, TRUNCATE, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { lockedHeat, png, upload } from "./scoring-world.js";

let pool: pg.Pool;
let w: World;

type Outcome = "taken" | "refused" | "unreachable" | "lost";
type Step = "register" | "decide";
type Caller = "upload" | "upload retry" | "page load";

interface Expected {
  /** Our row's state, or null when the screen is gone. */
  row: string | null;
  /** `kept` with the screen, or `dropped` (due for the sweep). */
  file: "kept" | "dropped";
  /** The status a retry of the upload with its key is answered. */
  answer: number;
  /** Whether matches holds a screenshot of it. */
  inMatches: boolean;
}

// prettier-ignore
const OUTCOMES: [Outcome, Step, Expected][] = [
  ["taken",       "register", { row: "saved",       file: "kept",    answer: 201, inMatches: true }],
  ["taken",       "decide",   { row: "saved",       file: "kept",    answer: 201, inMatches: true }],
  // A rule of the match refused the screenshot: it goes, and the refusal is the upload's answer.
  ["refused",     "register", { row: null,          file: "dropped", answer: 409, inMatches: false }],
  // Refused once matches has it: the state matches holds it in (the decide left it a draft).
  ["refused",     "decide",   { row: "draft",       file: "kept",    answer: 201, inMatches: true }],
  ["unreachable", "register", { row: "registering", file: "kept",    answer: 201, inMatches: false }],
  ["unreachable", "decide",   { row: "registering", file: "kept",    answer: 201, inMatches: true }],
  // Matches took it, the answer was lost: it may hold it saved, so the screen and its file stay.
  ["lost",        "register", { row: "registering", file: "kept",    answer: 201, inMatches: true }],
  ["lost",        "decide",   { row: "registering", file: "kept",    answer: 201, inMatches: true }],
];
const CALLERS: Caller[] = ["upload", "upload retry", "page load"];
const ROWS = CALLERS.flatMap((caller) => OUTCOMES.map(([o, s, e]) => ({ caller, o, s, e })));

describe.skipIf(!DATABASE_URL)(
  "registerScreen: every outcome at every step from every caller",
  () => {
    beforeAll(async () => {
      pool = await freshDatabase();
    });
    afterAll(async () => {
      await pool.end();
    });
    beforeEach(async () => {
      await pool.query(TRUNCATE);
      w = await world(pool);
    });

    test.each(ROWS)("$o at $s, from the $caller", async ({ caller, o, s, e }) => {
      const heat = await lockedHeat(w, ["p1", "p2"]);
      const url = `${heat.base}/score-screens?as=crew`;
      const key = "up-outcomes-1444";
      // The retry and the page load take a screen the upload left `registering`: matches was down.
      if (caller !== "upload") {
        w.matches.crewDown = true;
        expect((await upload(w, "mika", url, await png(), key)).statusCode).toBe(201);
        w.matches.crewDown = false;
      }
      if (o !== "taken") w.matches.shots.fault = { step: s, outcome: o };
      const res =
        caller === "page load"
          ? await w.call("mika", "GET", `${heat.base}/scoring`)
          : await upload(w, "mika", url, await png(), key);
      expect(w.matches.shots.fault).toBeNull(); // the fault was met at its step
      const refusedNow = caller !== "page load" && e.answer === 409;
      expect(res.statusCode).toBe(caller === "page load" ? 200 : refusedNow ? 409 : 201);

      const rows = (await pool.query(`SELECT id, file, state FROM tournament_screens`)).rows as {
        id: string;
        file: string;
        state: string;
      }[];
      expect(rows.map((r) => r.state)).toEqual(e.row === null ? [] : [e.row]);
      const drops = (
        await pool.query(`SELECT file FROM tournament_file_drops WHERE kind = 'screens'`)
      ).rows as { file: string }[];
      expect(drops).toHaveLength(e.file === "dropped" ? 1 : 0);
      expect(w.matches.screenshots).toHaveLength(e.inMatches ? 1 : 0);

      const kept = (
        await pool.query(`SELECT status, body FROM tournament_idempotency WHERE key = $1`, [key])
      ).rows as { status: number; body: { error?: { code: string } } }[];
      expect(kept.map((k) => k.status)).toEqual([e.answer]);
      if (e.answer === 409) expect(kept[0]?.body.error?.code).toBe("match_scored");
    });
  },
);
