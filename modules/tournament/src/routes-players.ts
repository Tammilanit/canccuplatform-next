/**
 * Sign-up and the crew's knobs on a session (contracts/tournament.md, Sign-up): the player's one
 * tap, Remind me and Ask to join; the crew's latecomers, removals, join requests, reopen, close,
 * delay, cancel and place.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { conflict, notFound } from "./errors.js";
import {
  CREW,
  SETTINGS,
  actorOf,
  checkWritable,
  crew,
  idempotent,
  keyFor,
  member,
  tenantOf,
} from "./http.js";
import type { AppDeps } from "./http.js";
import { addPlayer, findRegistration, notLocked, removePlayer } from "./registration.js";
import type { Member } from "./registration.js";
import { sessionWrite } from "./routes-sessions.js";
import { cancelSession, delaySession } from "./knobs.js";
import { mustSession, newId, onSession, remember } from "./store.js";
import { body, bool, int, nullableStr, oneOf, str } from "./validate.js";
import { sessionView } from "./views.js";

type P = { Params: { session: string; user?: string; request?: string } };
const BASE = "/api/tournament/sessions/:session";
const STAFF = [CREW, SETTINGS];

async function asMember(deps: AppDeps, request: FastifyRequest) {
  const s = await member(deps, request, "/tournament/");
  const { discord_user_id } = await deps.people(s.userId);
  return { session: s, person: { user_id: s.userId, discord_user_id, name: s.userName } };
}

export function playerRoutes(app: FastifyInstance, deps: AppDeps): void {
  // One tap joins or leaves (gap 15): the same tap twice answers the same.
  app.put<P>(`${BASE}/registration/me`, async (request, reply) => {
    checkWritable(request);
    const want = bool(body(request), "registered", true);
    const { session, person } = await asMember(deps, request);
    const tenant = tenantOf(request).tenant_id;
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      const done = await onSession(deps, c, request.params.session, actorOf(session), (w) =>
        want
          ? addPlayer(deps, w, tenant, person, "self", keyFor(request, "entrants"))
          : removePlayer(deps, w, tenant, person.user_id, "self", keyFor(request, "entrants")),
      );
      const mine = done.after.registrations.find((r) => r.user_id === person.user_id);
      return {
        status: 200,
        body: {
          session: sessionView(done.after),
          registered: mine !== undefined,
          state: mine?.state ?? null,
        },
      };
    });
  });

  // Remind me (gap 16): the last call names who asked and has not joined.
  const interest = async (request: FastifyRequest<P>, reply: FastifyReply, on: boolean) => {
    checkWritable(request);
    const { session, person } = await asMember(deps, request);
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      await mustSession(c, request.params.session);
      if (on)
        await c.query(
          `INSERT INTO tournament_interests (session_id, user_id, discord_user_id, name, created_at)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
          [request.params.session, person.user_id, person.discord_user_id, person.name, deps.now()],
        );
      else
        await c.query(`DELETE FROM tournament_interests WHERE session_id = $1 AND user_id = $2`, [
          request.params.session,
          person.user_id,
        ]);
      return { status: 200, body: { interest: on } };
    });
  };
  app.put<P>(`${BASE}/interest/me`, (request, reply) => interest(request, reply, true));
  app.delete<P>(`${BASE}/interest/me`, (request, reply) => interest(request, reply, false));

  // Ask to join after the close (gap 16): once per person and session.
  app.post<P>(`${BASE}/join-requests`, async (request, reply) => {
    checkWritable(request);
    const { session, person } = await asMember(deps, request);
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      const done = await onSession(deps, c, request.params.session, actorOf(session), async (w) => {
        notLocked(w);
        if (findRegistration(w, person.user_id) !== undefined)
          throw conflict("already_registered", "You are signed up already.");
        const { rows } = await w.c.query(
          `SELECT * FROM tournament_join_requests WHERE session_id = $1 AND user_id = $2`,
          [w.l.s.id, person.user_id],
        );
        if (rows[0] !== undefined) return { join_request: rows[0] };
        const id = newId("jr");
        const made = await w.c.query(
          `INSERT INTO tournament_join_requests (id, session_id, user_id, discord_user_id, name, state, created_at)
           VALUES ($1, $2, $3, $4, $5, 'pending', $6) RETURNING *`,
          [id, w.l.s.id, person.user_id, person.discord_user_id, person.name, w.now],
        );
        w.send("tournament.join_request.created", (after) => ({
          session_id: after.s.id,
          request_id: id,
          person,
        }));
        return { join_request: made.rows[0] };
      });
      return { status: 201, body: done.value };
    });
  });

  app.get<P>(`${BASE}/join-requests`, async (request) => {
    await crew(deps, request, STAFF);
    return deps.db.tenant(async (c) => {
      await mustSession(c, request.params.session);
      const { rows } = await c.query(
        `SELECT * FROM tournament_join_requests WHERE session_id = $1 ORDER BY created_at, id`,
        [request.params.session],
      );
      return { join_requests: rows };
    });
  });

  app.post<P>("/api/tournament/join-requests/:request/decide", async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, STAFF);
    const decision = oneOf(body(request), "decision", ["accept", "decline"], "accept");
    const tenant = tenantOf(request).tenant_id;
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      const { rows } = await c.query(`SELECT * FROM tournament_join_requests WHERE id = $1`, [
        request.params.request,
      ]);
      const jr = rows[0] as (Member & { session_id: string; state: string }) | undefined;
      if (jr === undefined) throw notFound("join request");
      if (jr.state !== "pending")
        throw conflict("request_decided", "The request has already been decided.");
      const done = await onSession(deps, c, jr.session_id, actorOf(session), async (w) => {
        // The session lock is held here, so a second decision at the same moment sees the first.
        const fresh = await w.c.query(`SELECT state FROM tournament_join_requests WHERE id = $1`, [
          request.params.request,
        ]);
        if ((fresh.rows[0] as { state: string }).state !== "pending")
          throw conflict("request_decided", "The request has already been decided.");
        if (decision === "accept")
          await addPlayer(deps, w, tenant, jr, "crew", keyFor(request, "entrants"));
        await w.c.query(
          `UPDATE tournament_join_requests SET state = $2, decided_by_user_id = $3, decided_at = $4 WHERE id = $1 AND state = 'pending'`,
          [
            request.params.request,
            decision === "accept" ? "accepted" : "declined",
            session.userId,
            w.now,
          ],
        );
        w.touch();
      });
      return { status: 200, body: { session: sessionView(done.after) } };
    });
  });

  app.get<P>(`${BASE}/players`, async (request) => {
    await crew(deps, request, STAFF);
    const l = await deps.db.tenant((c) => mustSession(c, request.params.session));
    return { players: l.registrations };
  });

  // Latecomers until Lock (design section 5, the people knob).
  app.post<P>(`${BASE}/players`, async (request, reply) => {
    const b = body(request);
    const userId = str(b, "user_id", { max: 100 }) as string;
    const name = str(b, "name", { max: 100 }) as string;
    const discord = nullableStr(b, "discord_user_id", 25);
    const known = discord === undefined ? (await deps.people(userId)).discord_user_id : discord;
    const tenant = tenantOf(request).tenant_id;
    return sessionWrite(deps, request, reply, STAFF, async (w) => {
      const p = { user_id: userId, discord_user_id: known, name };
      await addPlayer(deps, w, tenant, p, "crew", keyFor(request, "entrants"));
    });
  });

  app.delete<P>(`${BASE}/players/:user`, async (request, reply) => {
    const tenant = tenantOf(request).tenant_id;
    return sessionWrite(deps, request, reply, STAFF, async (w) => {
      await removePlayer(
        deps,
        w,
        tenant,
        request.params.user as string,
        "crew",
        keyFor(request, "entrants"),
      );
    });
  });

  // Reopen for a while (U19) and close now.
  app.post<P>(`${BASE}/registration/reopen`, async (request, reply) => {
    const minutes = int(body(request), "minutes", 1, 120);
    return sessionWrite(deps, request, reply, STAFF, async (w) => {
      notLocked(w);
      const until = new Date(w.now.getTime() + minutes * 60_000);
      await w.c.query(
        `UPDATE tournament_sessions SET status = 'registration_open', registration_reopened_until = $2, last_call_at = NULL WHERE id = $1`,
        [w.l.s.id, until],
      );
      await remember(w.c, {
        tournament_id: w.l.s.tournament_id,
        session_id: w.l.s.id,
        action: "registration.reopened",
        actor: w.actor,
        at: w.now,
        data: { minutes },
      });
      w.emit("tournament.registration.reopened", () => ({
        until: until.toISOString(),
        actor_user_id: w.actor.user_id,
      }));
    });
  });

  app.post<P>(`${BASE}/registration/close`, async (request, reply) =>
    sessionWrite(deps, request, reply, STAFF, async (w) => {
      notLocked(w);
      if (w.l.s.status !== "registration_open") return;
      await w.c.query(
        `UPDATE tournament_sessions SET status = 'registration_closed', registration_reopened_until = NULL WHERE id = $1`,
        [w.l.s.id],
      );
      w.emit("tournament.registration.closed", () => ({ actor_user_id: w.actor.user_id }));
    }),
  );

  app.post<P>(`${BASE}/delay`, async (request, reply) => {
    const b = body(request);
    const minutes = int(b, "minutes", 1, 240);
    const scope = oneOf(b, "scope", ["session", "following"], "session");
    checkWritable(request);
    const session = await crew(deps, request, STAFF);
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      const after = await delaySession(
        deps,
        c,
        request.params.session,
        actorOf(session),
        minutes,
        scope,
      );
      return { status: 200, body: { session: sessionView(after) } };
    });
  });

  app.post<P>(`${BASE}/cancel`, async (request, reply) => {
    const reason = nullableStr(body(request), "reason", 500) ?? null;
    const tenant = tenantOf(request).tenant_id;
    return sessionWrite(deps, request, reply, STAFF, (w) =>
      cancelSession(deps, w, tenant, reason, keyFor(request, "run")),
    );
  });

  // Where the session plays and its lobby id (gap 6): the crew's, any time.
  app.put<P>(`${BASE}/place`, async (request, reply) => {
    const b = body(request);
    const place = nullableStr(b, "where", 60) ?? null;
    const lobby = nullableStr(b, "lobby_id", 60) ?? null;
    return sessionWrite(deps, request, reply, STAFF, async (w) => {
      if (place === w.l.s.place && lobby === w.l.s.lobby_id) return;
      await w.c.query(`UPDATE tournament_sessions SET place = $2, lobby_id = $3 WHERE id = $1`, [
        w.l.s.id,
        place,
        lobby,
      ]);
      w.emit("tournament.session.changed", () => ({
        changed: ["lobby_id", "where"],
        actor_user_id: w.actor.user_id,
      }));
    });
  });
}
