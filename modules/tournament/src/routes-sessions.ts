/**
 * Sessions (contracts/tournament.md, Sessions): read by anyone at the event, set up by the lead,
 * previewed by the lead and the crew. Every write is one session's, under its row lock.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { SqlClient } from "@canccu/kit";
import { conflict, invalid } from "./errors.js";
import { NO_ART, readArts, storedArt, withArtFiles } from "./game-art.js";
import { resolveGame } from "./games.js";
import { cancelRun } from "./knobs.js";
import {
  CREW,
  SETTINGS,
  actorOf,
  checkWritable,
  crew,
  idFor,
  idempotent,
  keyFor,
  replayed,
  tenantOf,
} from "./http.js";
import type { AppDeps } from "./http.js";
import {
  changeSession,
  defaultTournament,
  insertSession,
  lockedNow,
  readNewSession,
} from "./sessions.js";
import { changedGame, gameOf } from "./session-game.js";
import { seatFinalists } from "./routes-finals.js";
import { mustSession, mustTournament, onSession, remember } from "./store.js";
import type { Loaded, Work } from "./store.js";
import type { Actor } from "./types.js";
import { body } from "./validate.js";
import { matchView, sessionView } from "./views.js";

type P = {
  Params: { session: string };
  Querystring: { tournament_id?: string; team_sizes?: string };
};

/** The session as the API answers it: the Session, its matches and, once finished, its results. */
export function sessionAnswer(l: Loaded) {
  return {
    session: sessionView(l),
    matches: l.matches.map((m) => matchView(l, m)),
    results: l.s.results ?? [],
  };
}

/** One write to one session by a person with one of `rights`; the answer is the session after it. */
export async function sessionWrite(
  deps: AppDeps,
  request: FastifyRequest<{ Params: { session: string } }>,
  reply: FastifyReply,
  rights: readonly string[],
  fn: (w: Work, actor: Actor) => Promise<unknown>,
  status = 200,
): Promise<FastifyReply> {
  checkWritable(request);
  return writeAs(deps, request, reply, await crew(deps, request, rights), fn, status);
}

/** sessionWrite for a person whose rights were checked already. */
async function writeAs(
  deps: AppDeps,
  request: FastifyRequest<{ Params: { session: string } }>,
  reply: FastifyReply,
  session: Awaited<ReturnType<typeof crew>>,
  fn: (w: Work, actor: Actor) => Promise<unknown>,
  status = 200,
): Promise<FastifyReply> {
  const actor = actorOf(session);
  return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
    const done = await onSession(deps, c, request.params.session, actor, (w) => fn(w, actor));
    const extra = typeof done.value === "object" && done.value !== null ? done.value : {};
    return { status, body: { session: sessionView(done.after), ...extra } };
  });
}

async function listSessions(c: SqlClient, tournament: string | undefined): Promise<Loaded[]> {
  const { rows } = await c.query(
    `SELECT id FROM tournament_sessions WHERE ($1::text IS NULL OR tournament_id = $1) ORDER BY starts_at, id LIMIT 500`,
    [tournament ?? null],
  );
  const out: Loaded[] = [];
  for (const { id } of rows as { id: string }[]) out.push(await mustSession(c, id));
  return out;
}

export function sessionRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get<P>("/api/tournament/sessions", async (request) => ({
    sessions: (await deps.db.tenant((c) => listSessions(c, request.query.tournament_id))).map(
      sessionView,
    ),
  }));

  app.get<P>("/api/tournament/sessions/:session", async (request) =>
    sessionAnswer(await deps.db.tenant((c) => mustSession(c, request.params.session))),
  );

  app.post("/api/tournament/sessions", async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    if (await replayed(deps, request, reply, `user:${session.userId}`)) return reply;
    const actor = actorOf(session);
    const b = body(request);
    const tenant = tenantOf(request).tenant_id;
    // The game and its art are read before the write: a slow link holds no lock (#1145).
    const game = await resolveGame(deps, request.headers.host ?? "", gameOf(b));
    const images = await readArts(deps, [{ url: game.art_url, before: NO_ART }]);
    return withArtFiles(
      deps,
      (files) =>
        idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
          const tournament =
            typeof b.tournament_id === "string"
              ? (await mustTournament(c, b.tournament_id)).id
              : await defaultTournament(c, deps.now());
          const n = readNewSession(game, b, tournament, idFor(request, "ts", "session"));
          await insertSession(deps, c, tenant, n, keyFor(request, "run"), files);
          await remember(c, {
            tournament_id: tournament,
            session_id: n.id,
            action: "session.added",
            actor,
            at: deps.now(),
          });
          // A final made after the lead confirmed the finalists starts with them as its players.
          if (n.is_final)
            await seatFinalists(deps, c, tenant, tournament, actor, keyFor(request, "final"));
          const done = await onSession(deps, c, n.id, actor, (w) => {
            w.emit("tournament.session.added", () => ({ actor_user_id: actor.user_id }));
            if (w.l.s.status === "registration_open")
              w.emit("tournament.registration.opened", () => ({ actor_user_id: actor.user_id }));
            return Promise.resolve();
          });
          return { status: 201, body: sessionAnswer(done.after) };
        }),
      images,
    );
  });

  app.patch<P>("/api/tournament/sessions/:session", async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    if (await replayed(deps, request, reply, `user:${session.userId}`)) return reply;
    const b = body(request);
    const tenant = tenantOf(request).tenant_id;
    // The game the change sends and its art are read before the write, from the session as it
    // stands: the same link sent again reads nothing (#1145).
    const { s } = await deps.db.tenant((c) => mustSession(c, request.params.session));
    const game = await changedGame(deps, request.headers.host ?? "", b, s);
    const url = game === null ? s.game_art_url : game.game.art_url;
    const images = await readArts(deps, [{ url, before: storedArt(s) }]);
    return withArtFiles(
      deps,
      (files) =>
        writeAs(deps, request, reply, session, async (w) => {
          await changeSession(deps, w, tenant, game, b, keyFor(request, "run"), files);
        }),
      images,
    );
  });

  app.delete<P>("/api/tournament/sessions/:session", async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    const actor = actorOf(session);
    const tenant = tenantOf(request).tenant_id;
    return withArtFiles(deps, (files) =>
      idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
        const l = await mustSession(c, request.params.session, true);
        const s = l.s;
        files.drop(storedArt(s));
        if (s.status !== "cancelled" && lockedNow(s))
          throw conflict("session_started", "A session that started stays: cancel it instead.");
        if (s.run?.state !== "cancelled") {
          await cancelRun(
            deps,
            tenant,
            s.run_id,
            "The session was removed.",
            keyFor(request, "run"),
          );
        }
        await c.query(`DELETE FROM tournament_sessions WHERE id = $1`, [s.id]);
        await remember(c, {
          tournament_id: s.tournament_id,
          session_id: s.id,
          action: "session.removed",
          actor,
          at: deps.now(),
        });
        await deps.outbox.add(
          c,
          "tournament.session.removed",
          { session_id: s.id, actor_user_id: actor.user_id },
          { version: 1 },
        );
        return { status: 204, body: null };
      }),
    );
  });

  app.get<P>("/api/tournament/sessions/:session/preview", async (request) => {
    await crew(deps, request, [SETTINGS, CREW]);
    const l = await deps.db.tenant((c) => mustSession(c, request.params.session));
    const raw = request.query.team_sizes;
    const sizes = raw === undefined ? [l.s.settings.team_size] : raw.split(",").map(Number);
    if (sizes.length > 8 || !sizes.every((n) => Number.isInteger(n) && n >= 1 && n <= 16))
      throw invalid("team_sizes", "up to 8 sizes from 1 to 16");
    return deps.matches.preview(tenantOf(request).tenant_id, l.s.run_id, sizes);
  });
}
