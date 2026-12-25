/**
 * Score ready from the scoring page (design section 7): the sheet is checked (no row waiting for
 * the game master, a result to send), kept as published, then the match's games and its Score
 * ready step go to matches as the person pressing it. matches then settles the run, and its
 * `matches.run.settled` (or a bracket match's `matches.match.scored`) brings the points, the
 * reveal and the standings (`settle.ts`). The published sheet is committed before matches is
 * called, so the settlement always finds it; a refusal from matches takes it back.
 */
import { KitError } from "@lanstage/kit";
import type { FastifyRequest } from "fastify";
import { conflict } from "./errors.js";
import { keyFor, tenantOf } from "./http.js";
import type { AppDeps } from "./http.js";
import { crewOk as ok } from "./matches-client.js";
import type { AsPerson } from "./matches-client.js";
import { decisionsOf, matchCtx, sheetOf } from "./scoring.js";
import type { MatchCtx, Published } from "./scoring.js";
import { isBracket } from "./views.js";

/** The games to send: the tapped order (then the rest) for placements, else the sheet's games. */
function gamesOf(ctx: MatchCtx, published: Published, games: string[][]): string[][] {
  if (ctx.kind !== "placements") return games;
  const sides = ctx.m.sides.map((s) => s.side_id);
  const tapped = published.order.filter((x) => sides.includes(x));
  return [[...tapped, ...sides.filter((x) => !tapped.includes(x))]];
}

export async function scoreReady(
  deps: AppDeps,
  request: FastifyRequest,
  who: AsPerson,
  sessionId: string,
  matchId: string,
  userId: string,
): Promise<void> {
  const tenant = tenantOf(request).tenant_id;
  const prepared = await deps.db.tenant(async (c) => {
    const ctx = await matchCtx(deps, c, tenant, sessionId, matchId, true, true);
    const { decisions, published } = await decisionsOf(c, ctx);
    if (published !== null || ctx.m.state === "scored")
      throw conflict("match_scored", "The match is scored: a change now is a correction.");
    const { sheet } = await sheetOf(deps, c, ctx, who, decisions);
    if (sheet.open > 0)
      throw conflict(
        "scoring_open",
        `${String(sheet.open)} ${sheet.open === 1 ? "row needs" : "rows need"} you before Score ready.`,
      );
    // E13: nothing is pre-picked, so a result is the game master's (or the read's) or none.
    const none =
      ctx.kind === "placements" ? sheet.order.length === 0 : decisions.games.length === 0;
    if (none) throw conflict("no_result", "Place the winner first.");
    // matches has no game delete: a game it holds that the sheet dropped would still decide.
    if (ctx.kind !== "placements" && ctx.m.games.length > decisions.games.length)
      throw conflict(
        "games_held",
        "Matches already holds more games than this sheet: put the games back, or correct the result.",
      );
    const kept: Published = {
      kind: ctx.kind,
      order: sheet.order,
      rows: sheet.rows,
      awards: decisions.awards,
    };
    await c.query(
      `INSERT INTO tournament_sheets (match_id, session_id, decisions, published, updated_at, updated_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (tenant_id, match_id) DO UPDATE SET decisions = EXCLUDED.decisions,
         published = EXCLUDED.published, updated_at = EXCLUDED.updated_at, updated_by_user_id = EXCLUDED.updated_by_user_id`,
      [matchId, sessionId, JSON.stringify(decisions), JSON.stringify(kept), deps.now(), userId],
    );
    return { ctx, games: gamesOf(ctx, kept, decisions.games) };
  });
  const { ctx, games } = prepared;
  const base = `${ctx.run.id}/matches/${ctx.m.id}`;
  try {
    for (const [i, result] of games.entries()) {
      const had = ctx.m.games[i];
      if (had !== undefined && JSON.stringify(had.result) === JSON.stringify(result)) continue;
      const key = keyFor(request, `${matchId}-game-${String(i + 1)}`);
      ok(
        had === undefined
          ? await deps.matches.asCrew(who, "POST", `${base}/games`, { result }, key)
          : await deps.matches.asCrew(
              who,
              "PUT",
              `${base}/games/${String(i + 1)}`,
              { result },
              key,
            ),
      );
    }
    const step = isBracket(ctx.l.s)
      ? `${base}/steps/score_ready`
      : `${ctx.run.id}/steps/score_ready`;
    ok(await deps.matches.asCrew(who, "POST", step, {}, keyFor(request, `${matchId}-score-ready`)));
  } catch (err) {
    if (await tookIt(deps, tenant, ctx, err)) return;
    await deps.db.tenant((c) =>
      c.query(`UPDATE tournament_sheets SET published = NULL WHERE match_id = $1`, [matchId]),
    );
    throw err;
  }
}

// Matches just failed the call, so its first re-read may fail as well: a few reads, each after a
// longer wait, before the sheet is taken back. Score ready runs inside the request's transaction,
// so the waits and the reads together end at one deadline: a matches that hangs costs about 5 s,
// not the client's own 5 s timeout for every read.
const REREAD_WAITS_MS = [0, 250, 500, 1000];
const REREAD_DEADLINE_MS = 5000;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The read's answer, or null when it fails or is still out after `ms`. */
async function within<T>(read: Promise<T>, ms: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((r) => {
    timer = setTimeout(() => {
      r(null);
    }, ms);
  });
  try {
    return await Promise.race([read.catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether matches scored the match although the call failed: a timeout or a 5xx may come after
 * matches took the step, and taking the sheet back then would leave the settlement without it.
 * A refusal (4xx) changed nothing; a run that cannot be read by the deadline is taken as not
 * scored.
 */
export async function tookIt(deps: AppDeps, tenant: string, ctx: MatchCtx, err: unknown) {
  if (err instanceof KitError && err.status < 500) return false;
  const deadline = Date.now() + REREAD_DEADLINE_MS;
  for (const wait of REREAD_WAITS_MS) {
    if (wait > 0) await sleep(Math.min(wait, Math.max(0, deadline - Date.now())));
    const left = deadline - Date.now();
    if (left <= 0) break;
    const run = await within(deps.matches.run(tenant, ctx.run.id), left);
    if (run !== null) return run.matches.find((m) => m.id === ctx.m.id)?.state === "scored";
  }
  return false;
}
