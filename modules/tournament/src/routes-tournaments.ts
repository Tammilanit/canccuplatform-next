/**
 * Tournaments (contracts/tournament.md, Tournaments): one by default, several allowed, each with
 * its own settings and standings (P8). Read by anyone at the event; set up by the lead.
 */
import type { FastifyInstance } from "fastify";
import { invalid } from "./errors.js";
import { CREW, SETTINGS, actorOf, checkWritable, crew, idempotent } from "./http.js";
import type { AppDeps } from "./http.js";
import { recalculate } from "./points.js";
import { DEFAULT_SETTINGS, lockSessionsOf, mustTournament, newId, remember } from "./store.js";
import { tournamentSettings } from "./settings.js";
import type { PointsTable, TournamentRow } from "./types.js";

/** jsonb returns keys in its own order, so a points table is compared field by field. */
const samePoints = (a: PointsTable, b: PointsTable): boolean =>
  a.rest === b.rest &&
  a.no_show === b.no_show &&
  a.ranks.length === b.ranks.length &&
  a.ranks.every((r, i) => r === b.ranks[i]);
import { body, nullableStr, str } from "./validate.js";
import { tournamentView } from "./views.js";

type P = { Params: { tournament: string } };

export function tournamentRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get("/api/tournament/tournaments", async () => {
    const rows = await deps.db.tenant(async (c) => {
      const r = await c.query(
        `SELECT * FROM tournament_tournaments ORDER BY is_default DESC, created_at, id`,
        [],
      );
      return r.rows as unknown as TournamentRow[];
    });
    return { tournaments: rows.map(tournamentView) };
  });

  app.post("/api/tournament/tournaments", async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    const b = body(request);
    const name = str(b, "name", { max: 80 }) as string;
    const settings = tournamentSettings(b.settings);
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      const id = newId("tn");
      const { rows } = await c.query(`SELECT 1 FROM tournament_tournaments WHERE is_default`, []);
      await c.query(
        `INSERT INTO tournament_tournaments (id, name, is_default, settings, created_at) VALUES ($1, $2, $3, $4, $5)`,
        [id, name, rows.length === 0, JSON.stringify(settings), deps.now()],
      );
      await remember(c, {
        tournament_id: id,
        action: "tournament.added",
        actor: actorOf(session),
        at: deps.now(),
      });
      return { status: 201, body: { tournament: tournamentView(await mustTournament(c, id)) } };
    });
  });

  // A new points table recalculates every finished session's points, with the reason (D2).
  app.patch<P>("/api/tournament/tournaments/:tournament", async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    const actor = actorOf(session);
    const b = body(request);
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      // Before the tournament: a new points table rewrites every finished session (lockSessionsOf).
      if (b.settings !== undefined) await lockSessionsOf(c, request.params.tournament);
      const t = await mustTournament(c, request.params.tournament, true);
      const name = b.name === undefined ? t.name : (str(b, "name", { max: 80 }) as string);
      const settings = tournamentSettings(b.settings, { ...DEFAULT_SETTINGS, ...t.settings });
      const pointsChanged = !samePoints(settings.points, t.settings.points);
      const reason = nullableStr(b, "reason", 500) ?? null;
      if (pointsChanged && reason === null)
        throw invalid("reason", "a change of points after publishing needs a reason");
      await c.query(
        `UPDATE tournament_tournaments SET name = $2, settings = $3, revision = revision + 1 WHERE id = $1`,
        [t.id, name, JSON.stringify(settings)],
      );
      await remember(c, {
        tournament_id: t.id,
        action: "tournament.changed",
        reason,
        actor,
        at: deps.now(),
        data: { before: t.settings, after: settings },
      });
      if (pointsChanged) await recalculate(deps, c, t.id, actor, reason ?? "");
      return { status: 200, body: { tournament: tournamentView(await mustTournament(c, t.id)) } };
    });
  });

  app.get<P>("/api/tournament/tournaments/:tournament/history", async (request) => {
    await crew(deps, request, [SETTINGS, CREW]);
    return deps.db.tenant(async (c) => {
      await mustTournament(c, request.params.tournament);
      const { rows } = await c.query(
        `SELECT session_id, action, reason, actor_user_id, actor_name, at, data FROM tournament_history
         WHERE tournament_id = $1 ORDER BY at DESC, id DESC LIMIT 500`,
        [request.params.tournament],
      );
      return { history: rows };
    });
  });
}
