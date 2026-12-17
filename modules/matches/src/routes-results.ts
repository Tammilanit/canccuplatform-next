/**
 * Results: a match's games, its score screenshots (drafts until the runner saves, D26 B), and the
 * roster marked by hand when the bot cannot take it (E3). The scoring page is #128's; this is the
 * data it saves through.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Work } from "./act.js";
import { checkGame } from "./bracket.js";
import { conflict, invalid, notFound } from "./errors.js";
import {
  MANAGE,
  actorOf,
  checkWritable,
  crew,
  crewOf,
  idempotent,
  signedIn,
  writeRun,
} from "./http.js";
import type { AppDeps } from "./http.js";
import { onRun } from "./act.js";
import { claimRunner, matchOf } from "./runner.js";
import { BASE } from "./routes-runs.js";
import { rowsByHand, saveRoster } from "./rosters.js";
import { newId, sideMembers } from "./store.js";
import type { Actor } from "./types.js";
import { body, idList, oneOf, str } from "./validate.js";
import type { Body } from "./validate.js";
import { matchView } from "./view.js";

type Params = { run: string; match?: string; number?: string; shot?: string };

const emitGame = (w: Work, matchId: string, number: number) => {
  w.send("matches.match.game_recorded", (after) => ({
    run_id: after.run.id,
    revision: after.run.revision,
    game_number: number,
    match: matchView(
      after,
      after.matches.find((m) => m.id === matchId) ?? (after.matches[0] as never),
    ),
  }));
};

/** A cancelled run's results are final as they stand: nothing more is scored or decided. */
const notCancelled = (w: Work) => {
  if (w.r.run.state === "cancelled") throw conflict("run_cancelled", "The run was cancelled.");
};

export function resultRoutes(app: FastifyInstance, deps: AppDeps): void {
  const route = (
    method: "POST" | "PUT",
    path: string,
    who: (request: FastifyRequest) => Promise<Actor>,
    fn: (w: Work, b: Body, p: Params) => Promise<unknown>,
  ) => {
    app.route<{ Params: Params }>({
      method,
      url: `${BASE}/:run/${path}`,
      handler: async (request, reply) => {
        checkWritable(request);
        const actor = await who(request);
        const b = body(request);
        return writeRun(deps, request, reply, actor, request.params.run, (w) => {
          notCancelled(w);
          return fn(w, b, request.params);
        });
      },
    });
  };
  const manager = (request: FastifyRequest) => crew(deps, request, MANAGE);

  route("POST", "matches/:match/games", manager, async (w, b, p) => {
    const m = matchOf(w, p.match as string);
    await claimRunner(w, m.id);
    const result = idList(b, "result", 64);
    checkGame(w.r, m, result, false);
    const number = w.r.games.filter((g) => g.match_id === m.id).length + 1;
    await w.c.query(
      `INSERT INTO matches_games (match_id, number, result, recorded_by_user_id, recorded_at) VALUES ($1, $2, $3, $4, $5)`,
      [m.id, number, JSON.stringify(result), w.actor.user_id, w.now],
    );
    emitGame(w, m.id, number);
  });

  // "Edit any result" before the match's Score ready.
  route("PUT", "matches/:match/games/:number", manager, async (w, b, p) => {
    const m = matchOf(w, p.match as string);
    await claimRunner(w, m.id);
    const number = Number(p.number);
    if (!w.r.games.some((g) => g.match_id === m.id && g.number === number)) throw notFound("game");
    const result = idList(b, "result", 64);
    checkGame(w.r, m, result, true);
    await w.c.query(
      `UPDATE matches_games SET result = $3, recorded_by_user_id = $4, recorded_at = $5 WHERE match_id = $1 AND number = $2`,
      [m.id, number, JSON.stringify(result), w.actor.user_id, w.now],
    );
    emitGame(w, m.id, number);
  });

  // A score screenshot: the crew's, or a player's of this match (a draft in the runner's queue).
  app.post<{ Params: Params; Querystring: Record<string, unknown> }>(
    `${BASE}/:run/matches/:match/screenshots`,
    async (request, reply) => {
      checkWritable(request);
      const session = await signedIn(deps, request);
      // The side it is sent from, not the sender's rights: a crew member who plays sends their
      // own as a player (`as=player`, the tournament's hub), a draft like any player's.
      const asPlayer = oneOf(request.query, "as", ["crew", "player"], "crew") === "player";
      const isCrew = !asPlayer && crewOf(session, request);
      const b = body(request);
      const p = request.params;
      const actor = actorOf(session);
      const work = async (w: Work) => {
        notCancelled(w);
        const m = matchOf(w, p.match as string);
        const players = m.sides.flatMap((s) => sideMembers(w.r, s)).map((e) => e.user_id);
        if (!isCrew && !players.includes(session.userId)) {
          throw conflict(
            "not_a_player",
            "Only the crew and the match's players send its screenshots.",
          );
        }
        if (m.state === "scored") throw conflict("match_scored", "The match is scored.");
        const draft = b.draft ?? {};
        if (
          typeof draft !== "object" ||
          Array.isArray(draft) ||
          JSON.stringify(draft).length > 20_000
        ) {
          throw invalid("draft", "must be an object of at most 20 kB");
        }
        const id = newId("ss");
        await w.c.query(
          `INSERT INTO matches_screenshots (run_id, id, match_id, file, source, draft, state, uploaded_by_user_id, uploaded_by_name, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7, $8, $9)`,
          [
            w.r.run.id,
            id,
            m.id,
            str(b, "file", { max: 500 }),
            isCrew ? "crew" : "player",
            JSON.stringify(draft),
            session.userId,
            session.userName,
            w.now,
          ],
        );
        w.touch();
        return { screenshot_id: id };
      };
      // The run is crew-only (entrants' ids, rooms, requests): a player's answer is the id alone.
      if (isCrew) return writeRun(deps, request, reply, actor, p.run, work, 201);
      return idempotent(deps, request, reply, actor, async (c) => {
        const done = await onRun(deps, c, p.run, actor, work);
        return { status: 201, body: done.value };
      });
    },
  );

  // The runner saves a draft (it counts) or discards it.
  route("POST", "matches/:match/screenshots/:shot/decide", manager, async (w, b, p) => {
    const m = matchOf(w, p.match as string);
    await claimRunner(w, m.id);
    const state = oneOf(b, "decision", ["saved", "discarded"], "saved");
    const { rows } = await w.c.query(
      `UPDATE matches_screenshots SET state = $3, decided_by_user_id = $4, decided_at = $5
       WHERE id = $1 AND match_id = $2 AND state = 'draft' RETURNING id`,
      [p.shot, m.id, state, w.actor.user_id, w.now],
    );
    if (rows.length === 0) throw notFound("screenshot draft");
    w.touch();
  });

  // The manual roster (E3): the crew marks who is in the room.
  route("POST", "rosters", manager, async (w, b) => {
    await claimRunner(w);
    if (w.r.run.state !== "setup" && w.r.run.state !== "locked")
      throw conflict("run_settled", "The run is over.");
    await saveRoster(
      w,
      oneOf(b, "kind", ["lobby", "lock"], "lobby"),
      "manual",
      rowsByHand(w.r, b),
      w.now,
    );
  });

  app.get<{ Params: { run: string; match: string } }>(
    `${BASE}/:run/matches/:match/screenshots`,
    async (request) => {
      await crew(deps, request, "matches.run.read");
      return deps.db.tenant(async (c) => {
        const { rows } = await c.query(
          `SELECT id, match_id, file, source, draft, state, uploaded_by_user_id, uploaded_by_name, created_at, decided_at
         FROM matches_screenshots WHERE run_id = $1 AND match_id = $2 ORDER BY created_at, id`,
          [request.params.run, request.params.match],
        );
        return { screenshots: rows };
      });
    },
  );
}
