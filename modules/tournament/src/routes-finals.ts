/**
 * Standings, the grand final and the champions (contracts/tournament.md): the standings by D3's
 * chain, the tie-break order, the finalists the lead confirms (E5), the champions page and its
 * photos (U16, D9).
 */
import type { FastifyInstance } from "fastify";
import { KitError, holdCount, releaseHeld } from "@canccu/kit";
import type { SqlClient } from "@canccu/kit";
import { correctionsOf } from "./corrections.js";
import { notFound } from "./errors.js";
import { SETTINGS, actorOf, checkWritable, crew, idempotent, keyFor, tenantOf } from "./http.js";
import type { AppDeps } from "./http.js";
import {
  cleanPhoto,
  discardPhoto,
  photoBodies,
  readPhoto,
  writePhoto,
} from "./photos.js";
import { leaderboardChanged, standingsOf } from "./points.js";
import { syncEntrants } from "./sessions.js";
import { mustSession, mustTournament, newId, onSession, remember } from "./store.js";
import type { Actor } from "./types.js";
import { body, idList } from "./validate.js";
import { sessionView } from "./views.js";

type P = { Params: { tournament: string; slot?: string; photo?: string } };
const BASE = "/api/tournament/tournaments/:tournament";
const SLOTS = ["winner", "second", "third", "moment"];

async function confirmed(c: SqlClient, tournament: string) {
  const { rows } = await c.query(
    `SELECT user_id, discord_user_id, name, position, confirmed_by_user_id, confirmed_at FROM tournament_finalists
     WHERE tournament_id = $1 ORDER BY position`,
    [tournament],
  );
  return rows as { user_id: string | null; discord_user_id: string | null; name: string }[];
}

/** The final session's players become exactly the finalists, until its Lock. */
export async function seatFinalists(
  deps: AppDeps,
  c: SqlClient,
  tenant: string,
  tournament: string,
  actor: Actor,
  key: string,
) {
  const { rows } = await c.query(
    `SELECT id FROM tournament_sessions WHERE tournament_id = $1 AND is_final AND status NOT IN ('running', 'finished', 'cancelled')`,
    [tournament],
  );
  const people = (await confirmed(c, tournament)).filter((p) => p.user_id !== null);
  for (const { id } of rows as { id: string }[]) {
    await onSession(deps, c, id, actor, async (w) => {
      await w.c.query(`DELETE FROM tournament_registrations WHERE session_id = $1`, [id]);
      for (const [i, p] of people.entries())
        await w.c.query(
          `INSERT INTO tournament_registrations (session_id, user_id, discord_user_id, name, state, added_by, registered_at)
           VALUES ($1, $2, $3, $4, 'registered', 'finalist', $5)`,
          [id, p.user_id, p.discord_user_id, p.name, new Date(w.now.getTime() + i)],
        );
      await syncEntrants(deps, w, tenant, `${key}-${id}`.slice(0, 64));
      w.emit("tournament.session.changed", () => ({
        changed: ["registered_count"],
        actor_user_id: actor.user_id,
      }));
    });
  }
}

async function dropStale(deps: AppDeps, old: { file: string; bytes: number } | undefined) {
  if (old === undefined) return;
  // After the commit the change stands, so a tenants outage must not keep the old file: it goes
  // as a failed write's does. Released as for a local photo: tenants counts a moved one's bytes
  // again when it is removed.
  await discardPhoto(deps, old.file);
  await releaseHeld(deps.storage, old.bytes, deps.log);
}

export function finalsRoutes(app: FastifyInstance, deps: AppDeps): void {
  photoBodies(app);

  app.get<P>(`${BASE}/standings`, async (request) =>
    deps.db.tenant(async (c) => {
      const t = await mustTournament(c, request.params.tournament);
      return {
        tournament: { id: t.id, name: t.name },
        leaderboard_version: t.leaderboard_version,
        standings: await standingsOf(c, t.id),
        corrections: await correctionsOf(c, t.id),
      };
    }),
  );

  // D3's last link: the order a tie-break game decided.
  app.put<P>(`${BASE}/tie-break`, async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    const order = idList(body(request), "user_ids", 64);
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      const t = await mustTournament(c, request.params.tournament, true);
      await c.query(`UPDATE tournament_tournaments SET tie_break = $2 WHERE id = $1`, [
        t.id,
        JSON.stringify(order),
      ]);
      await remember(c, {
        tournament_id: t.id,
        action: "tie_break.recorded",
        actor: actorOf(session),
        at: deps.now(),
        data: { user_ids: order },
      });
      await leaderboardChanged(deps, c, t.id);
      return { status: 200, body: { standings: await standingsOf(c, t.id) } };
    });
  });

  app.get<P>(`${BASE}/finalists`, async (request) => {
    await crew(deps, request, [SETTINGS]);
    return deps.db.tenant(async (c) => {
      const t = await mustTournament(c, request.params.tournament);
      const proposed = (await standingsOf(c, t.id)).slice(0, t.settings.final_size).map((s) => ({
        user_id: s.person.user_id,
        name: s.person.name,
        rank: s.rank,
        points: s.points,
      }));
      return { final_size: t.settings.final_size, proposed, confirmed: await confirmed(c, t.id) };
    });
  });

  // E5: the lead confirms; a later change of the standings keeps them until confirmed again.
  app.put<P>(`${BASE}/finalists`, async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    const ids = idList(body(request), "user_ids", 64);
    const tenant = tenantOf(request).tenant_id;
    const actor = actorOf(session);
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      const t = await mustTournament(c, request.params.tournament, true);
      const known = new Map((await standingsOf(c, t.id)).map((s) => [s.person.user_id, s.person]));
      const missing = ids.find((id) => !known.has(id));
      if (missing !== undefined)
        throw new KitError(`${missing} has no points in this tournament.`, {
          status: 400,
          code: "invalid_request",
        });
      await c.query(`DELETE FROM tournament_finalists WHERE tournament_id = $1`, [t.id]);
      for (const [i, id] of ids.entries()) {
        const p = known.get(id);
        await c.query(
          `INSERT INTO tournament_finalists (tournament_id, position, user_id, discord_user_id, name, confirmed_by_user_id, confirmed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [t.id, i + 1, id, p?.discord_user_id ?? null, p?.name ?? "", actor.user_id, deps.now()],
        );
      }
      await remember(c, {
        tournament_id: t.id,
        action: "finalists.confirmed",
        actor,
        at: deps.now(),
        data: { user_ids: ids },
      });
      await seatFinalists(deps, c, tenant, t.id, actor, keyFor(request, "final"));
      await leaderboardChanged(deps, c, t.id);
      return { status: 200, body: { confirmed: await confirmed(c, t.id) } };
    });
  });

  app.get<P>(`${BASE}/champions`, async (request) =>
    deps.db.tenant(async (c) => {
      const t = await mustTournament(c, request.params.tournament);
      const { rows } = await c.query(
        `SELECT id, is_final FROM tournament_sessions WHERE tournament_id = $1 AND status = 'finished' ORDER BY starts_at, id`,
        [t.id],
      );
      let final = null;
      const sessions = [];
      for (const r of rows as { id: string; is_final: boolean }[]) {
        const l = await mustSession(c, r.id);
        const results = (l.s.results ?? []) as { rank: number | null }[];
        if (r.is_final)
          final = {
            session: sessionView(l),
            podium: results.filter((x) => x.rank !== null && x.rank <= 3),
          };
        else
          sessions.push({ session: sessionView(l), winners: results.filter((x) => x.rank === 1) });
      }
      const photos = await c.query(
        `SELECT id, slot, type, created_at FROM tournament_photos WHERE tournament_id = $1 ORDER BY slot`,
        [t.id],
      );
      return {
        tournament: { id: t.id, name: t.name },
        final,
        photos: (photos.rows as { id: string; slot: string }[]).map((p) => ({
          slot: p.slot,
          url: `/api/tournament/photos/${p.id}`,
        })),
        sessions,
      };
    }),
  );

  app.put<P>(`${BASE}/photos/:slot`, async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    const slot = request.params.slot ?? "";
    if (!SLOTS.includes(slot)) throw notFound("photo slot");
    const clean = await cleanPhoto(request.body, request.headers["content-type"]);
    // The old file and its quota go only once the replacement has committed: a rollback keeps both.
    let stale: { file: string; bytes: number } | undefined;
    const answered = await idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      const t = await mustTournament(c, request.params.tournament, true);
      await holdCount(c, deps.storage);
      const { rows } = await c.query(
        `DELETE FROM tournament_photos WHERE tournament_id = $1 AND slot = $2 RETURNING file, bytes`,
        [t.id, slot],
      );
      const old = rows[0] as { file: string; bytes: number } | undefined;
      await deps.storage.reserve(clean.image.length);
      const id = newId("ph");
      const file = `${id}.${clean.ext}`;
      try {
        await writePhoto(deps, file, clean.image);
        await c.query(
          `INSERT INTO tournament_photos (id, tournament_id, slot, file, type, bytes, uploaded_by_user_id, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [id, t.id, slot, file, clean.type, clean.image.length, session.userId, deps.now()],
        );
      } catch (err) {
        await discardPhoto(deps, file);
        await releaseHeld(deps.storage, clean.image.length, deps.log);
        throw err;
      }
      stale = old;
      return { status: 200, body: { slot, url: `/api/tournament/photos/${id}` } };
    });
    await dropStale(deps, stale);
    return answered;
  });

  app.delete<P>(`${BASE}/photos/:slot`, async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    let stale: { file: string; bytes: number } | undefined;
    const answered = await idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      await holdCount(c, deps.storage);
      const { rows } = await c.query(
        `DELETE FROM tournament_photos WHERE tournament_id = $1 AND slot = $2 RETURNING file, bytes`,
        [request.params.tournament, request.params.slot],
      );
      stale = rows[0] as { file: string; bytes: number } | undefined;
      return { status: 204, body: null };
    });
    await dropStale(deps, stale);
    return answered;
  });

  app.get<P>("/api/tournament/photos/:photo", async (request, reply) => {
    const row = await deps.db.tenant(async (c) => {
      const { rows } = await c.query(`SELECT file, type FROM tournament_photos WHERE id = $1`, [
        request.params.photo,
      ]);
      return rows[0] as { file: string; type: string } | undefined;
    });
    if (row === undefined) throw notFound("photo");
    const bytes = await readPhoto(deps.files, row.file);
    return reply.type(row.type).header("cache-control", "public, max-age=300").send(bytes);
  });
}
