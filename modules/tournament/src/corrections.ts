/**
 * Corrections after publishing (D7; contracts/tournament.md, Corrections): the lead changes a
 * finished session's places, no-shows or awards with a reason. Each correction is the result's
 * next version, a line of the history, `tournament.result.corrected` with the whole new list, and
 * the standings recomputed; the leaderboard lists the latest corrections with their reasons.
 */
import { points as pointsOf } from "@lanstage/tourney-core";
import type { FastifyInstance } from "fastify";
import type { SqlClient } from "@lanstage/kit";
import { conflict, invalid } from "./errors.js";
import { CREW, SETTINGS, actorOf, checkWritable, crew, idempotent } from "./http.js";
import type { AppDeps } from "./http.js";
import { leaderboardChanged, pointsRows, resultsOf } from "./points.js";
import { mustSession, onSession, remember } from "./store.js";
import { str } from "./validate.js";
import type { Body } from "./validate.js";
import { keepVersion } from "./versions.js";
import { isBracket, sessionName, singleMatchId } from "./views.js";

type P = { Params: { session: string } };

interface Change {
  user_id: string;
  rank?: number | null;
  no_show?: boolean;
  awards?: { id: string; name: string; points: number }[];
}

function changesOf(b: Body): Change[] {
  const list = b.players;
  if (!Array.isArray(list) || list.length === 0 || list.length > 64)
    throw invalid("players", "must list 1 to 64 players to correct");
  const changes = list.map((raw, i) => {
    const f = `players[${String(i)}]`;
    if (typeof raw !== "object" || raw === null) throw invalid(f, "must be an object");
    const x = raw as Body;
    const change: Change = { user_id: str(x, "user_id", { max: 100 }) ?? "" };
    if (x.rank !== undefined) {
      if (
        x.rank !== null &&
        (!Number.isInteger(x.rank) || (x.rank as number) < 1 || (x.rank as number) > 64)
      )
        throw invalid(`${f}.rank`, "must be a place from 1 to 64, or null for took part");
      change.rank = x.rank as number | null;
    }
    if (x.no_show !== undefined) {
      if (typeof x.no_show !== "boolean") throw invalid(`${f}.no_show`, "must be true or false");
      change.no_show = x.no_show;
    }
    if (x.awards !== undefined) {
      if (!Array.isArray(x.awards) || x.awards.length > 16)
        throw invalid(`${f}.awards`, "must be a list");
      change.awards = x.awards.map((a, j) => {
        const award = (a ?? {}) as Body;
        const points = award.points;
        if (typeof points !== "number" || !Number.isInteger(points) || Math.abs(points) > 100)
          throw invalid(
            `${f}.awards[${String(j)}].points`,
            "must be a whole number from -100 to 100",
          );
        return {
          id: typeof award.id === "string" ? award.id.slice(0, 100) : "extra",
          name: str(award, "name", { max: 40 }) ?? "",
          points,
        };
      });
    }
    return change;
  });
  // A player listed twice would leave the result with whichever change came last.
  if (new Set(changes.map((x) => x.user_id)).size !== changes.length)
    throw invalid("players", "must list each player once");
  return changes;
}

/** The latest corrections of a tournament, for its leaderboard (D7). */
export async function correctionsOf(c: SqlClient, tournamentId: string) {
  const { rows } = await c.query(
    `SELECT v.session_id, v.version, v.reason, v.at, v.actor_name, s.game_name, s.label
     FROM tournament_result_versions v
     JOIN tournament_sessions s ON s.tenant_id = v.tenant_id AND s.id = v.session_id
     WHERE s.tournament_id = $1 AND v.version > 1 ORDER BY v.at DESC, v.version DESC LIMIT 10`,
    [tournamentId],
  );
  return (
    rows as {
      session_id: string;
      version: number;
      reason: string | null;
      at: Date;
      actor_name: string;
      game_name: string;
      label: string;
    }[]
  ).map((r) => ({
    session_id: r.session_id,
    session_name: r.label === "" ? r.game_name : `${r.game_name} ${r.label}`,
    version: r.version,
    reason: r.reason,
    by: r.actor_name,
    at: new Date(r.at).toISOString(),
  }));
}

export function correctionRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.post<P>("/api/tournament/sessions/:session/corrections", async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    const b = (request.body ?? {}) as Body;
    const reason = str(b, "reason", { max: 300 }) ?? "";
    if (reason.trim().length < 3) throw invalid("reason", "say why: it is shown with the result");
    const changes = changesOf(b);
    const actor = actorOf(session);
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      const done = await onSession(deps, c, request.params.session, actor, async (w) => {
        const { s, t } = w.l;
        if (s.status !== "finished")
          throw conflict("session_not_finished", "Only a published result is corrected.");
        const table = t.settings.points;
        for (const ch of changes) {
          // Read again per change: a teammate's earlier change may have moved this row's place.
          const rows = await pointsRows(c, s.id);
          const mine = rows.filter((r) => r.user_id === ch.user_id);
          if (mine.length === 0) throw invalid("players", `${ch.user_id} is not in this result`);
          // A team is placed (or a no-show) as one; awards stay the player's own.
          const teams = new Set(mine.map((r) => r.team_id).filter((x) => x !== null));
          const placing = ch.rank !== undefined || ch.no_show !== undefined;
          const rowsOf = placing
            ? rows.filter(
                (r) => r.user_id === ch.user_id || (r.team_id !== null && teams.has(r.team_id)),
              )
            : mine;
          for (const r of rowsOf) {
            const noShow = ch.no_show ?? r.no_show;
            const rank = noShow ? null : ch.rank === undefined ? r.rank : ch.rank;
            const awards = r.user_id === ch.user_id ? (ch.awards ?? r.awards) : r.awards;
            const base = noShow ? table.no_show : pointsOf({ ...table }, rank);
            await c.query(
              `UPDATE tournament_points SET rank = $3, no_show = $4, awards = $5, points_placing = $6, points = $7
               WHERE session_id = $1 AND position = $2`,
              [
                s.id,
                r.position,
                rank,
                noShow,
                JSON.stringify(awards),
                base,
                base + awards.reduce((n, a) => n + a.points, 0),
              ],
            );
          }
        }
        const results = resultsOf(await pointsRows(c, s.id));
        await c.query(`UPDATE tournament_sessions SET results = $2 WHERE id = $1`, [
          s.id,
          JSON.stringify(results),
        ]);
        // A bracket's season result is its last match's, as the points table's recalculation says.
        const last = await c.query(
          `SELECT id FROM tournament_matches WHERE session_id = $1 ORDER BY round DESC, label DESC LIMIT 1`,
          [s.id],
        );
        const match = isBracket(s)
          ? ((last.rows[0] as { id: string } | undefined)?.id ?? null)
          : singleMatchId(s.id);
        if (!isBracket(s))
          await c.query(`UPDATE tournament_matches SET results = $2 WHERE id = $1`, [
            match,
            JSON.stringify(results),
          ]);
        const version = await keepVersion(c, s.id, results, { reason, actor, at: w.now });
        await remember(c, {
          tournament_id: s.tournament_id,
          session_id: s.id,
          action: "result.corrected",
          reason,
          actor,
          at: w.now,
          data: { version, user_ids: changes.map((x) => x.user_id) },
        });
        w.send("tournament.result.corrected", () => ({
          session_id: s.id,
          match_id: match,
          results,
          reason,
          actor_user_id: actor.user_id,
          version,
        }));
        if (!s.is_final) await leaderboardChanged(deps, c, s.tournament_id, true);
        return { results, version };
      });
      return { status: 200, body: done.value };
    });
  });

  app.get<P>("/api/tournament/sessions/:session/results/versions", async (request) => {
    await crew(deps, request, [SETTINGS, CREW]);
    return deps.db.tenant(async (c) => {
      const l = await mustSession(c, request.params.session);
      const { rows } = await c.query(
        `SELECT version, results, reason, actor_user_id, actor_name, at FROM tournament_result_versions
         WHERE session_id = $1 ORDER BY version`,
        [l.s.id],
      );
      return {
        session: { id: l.s.id, name: sessionName(l.s) },
        versions: (
          rows as {
            version: number;
            results: unknown;
            reason: string | null;
            actor_user_id: string | null;
            actor_name: string;
            at: Date;
          }[]
        ).map((r) => ({
          version: r.version,
          results: r.results,
          reason: r.reason,
          by: { user_id: r.actor_user_id, name: r.actor_name },
          at: new Date(r.at).toISOString(),
        })),
      };
    });
  });
}
