/**
 * Clone (D14; contracts/tenants.md, Series and clone): a new event of the series takes the
 * source's tournaments and their sessions, shifted, each with a new run; never sign-ups, teams,
 * results, finalists or photos. The source is read in its own tenant context and the copy written
 * in the new one's, never both in one.
 */
import { screenFieldsIn } from "./screen-window.js";
import type { FastifyInstance } from "fastify";
import { MissingRight, isTenantId, withTenant } from "@lanstage/kit";
import type { SqlClient } from "@lanstage/kit";
import { conflict, invalid } from "./errors.js";
import {
  SETTINGS,
  actorOf,
  checkWritable,
  crew,
  idempotent,
  idFor,
  keyFor,
  replayed,
  tenantOf,
} from "./http.js";
import type { AppDeps } from "./http.js";
import { NO_ART, readArts, withArtFiles } from "./game-art.js";
import { insertSession } from "./sessions.js";
import { onSession, remember } from "./store.js";
import type { SessionRow, TournamentRow } from "./types.js";
import { body, int, str } from "./validate.js";

const MAX_SHIFT_SECONDS = 400 * 24 * 3600;

/** A clone only fills an event with no tournament yet. */
async function notEmpty(c: SqlClient): Promise<void> {
  const { rows } = await c.query(`SELECT 1 FROM tournament_tournaments LIMIT 1`, []);
  if (rows.length > 0)
    throw conflict("tournament_not_empty", "This event has a tournament already.");
}

export function cloneRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.post("/api/tournament/clone", async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [SETTINGS]);
    if (await replayed(deps, request, reply, `user:${session.userId}`)) return reply;
    const b = body(request);
    const source = str(b, "source_tenant_id", { max: 64 }) as string;
    const shift = int(b, "shift_seconds", -MAX_SHIFT_SECONDS, MAX_SHIFT_SECONDS) * 1000;
    const target = tenantOf(request).tenant_id;
    if (!isTenantId(source) || source === target)
      throw invalid("source_tenant_id", "another event");
    const series = await deps.series(request.headers.host ?? "", request.headers.cookie ?? "");
    if (!series.some((e) => e.id === source && e.caller_is_admin))
      throw new MissingRight("the source must be an event of this series that you run");
    // Checked before the source's links are read, one by one at up to 5 s each, and again in the
    // write, where it holds. The tournaments it sees may be this key's own first request, committed
    // since the lookup above together with its stored answer: that answer goes first.
    try {
      await deps.db.tenant(notEmpty);
    } catch (e) {
      if (await replayed(deps, request, reply, `user:${session.userId}`)) return reply;
      throw e;
    }
    const from = await withTenant(source, () =>
      deps.db.tenant(async (c) => {
        const t = await c.query(
          `SELECT * FROM tournament_tournaments ORDER BY is_default DESC, created_at, id`,
          [],
        );
        const s = await c.query(
          `SELECT * FROM tournament_sessions WHERE status <> 'cancelled' ORDER BY starts_at, id`,
          [],
        );
        return {
          tournaments: t.rows as unknown as TournamentRow[],
          sessions: s.rows as unknown as SessionRow[],
        };
      }),
    );
    const actor = actorOf(session);
    const at = (d: Date | null) => (d === null ? null : new Date(new Date(d).getTime() + shift));
    // The source's copy is the source event's file: the new event copies the link again, read
    // here before the write, so no link holds the new event's locks (#1145).
    const linkOf = (s: SessionRow) => s.game_art_source ?? s.game_art_url;
    const images = await readArts(
      deps,
      from.sessions.map((s) => ({ url: linkOf(s), before: NO_ART })),
    );
    return withArtFiles(
      deps,
      (files) =>
        idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
          await notEmpty(c);
          const ids = new Map<string, string>();
          for (const t of from.tournaments) {
            const id = idFor(request, "tn", `tournament-${t.id}`);
            ids.set(t.id, id);
            await c.query(
              `INSERT INTO tournament_tournaments (id, name, is_default, settings, created_at) VALUES ($1, $2, $3, $4, $5)`,
              [id, t.name, t.is_default, JSON.stringify(t.settings), deps.now()],
            );
            await remember(c, {
              tournament_id: id,
              action: "tournament.cloned",
              actor,
              at: deps.now(),
              data: { source },
            });
          }
          for (const s of from.sessions) {
            const id = idFor(request, "ts", `session-${s.id}`);
            await insertSession(
              deps,
              c,
              target,
              {
                id,
                tournament_id: ids.get(s.tournament_id) as string,
                game: { id: s.game_id, name: s.game_name, art_url: linkOf(s) },
                label: s.label,
                places: s.places,
                times: {
                  starts_at: at(s.starts_at) as Date,
                  registration_opens_at: at(s.registration_opens_at),
                  registration_closes_at: at(s.registration_closes_at) as Date,
                  ends_at: at(s.ends_at),
                },
                is_final: s.is_final,
                mode: s.mode,
                settings: s.settings,
                show_preset: s.show_preset,
                instructions_url: s.instructions_url,
                screen: screenFieldsIn(s),
              },
              keyFor(request, `run-${s.id}`),
              files,
            );
            await onSession(deps, c, id, actor, (w) => {
              w.emit("tournament.session.added", () => ({ actor_user_id: actor.user_id }));
              if (w.l.s.status === "registration_open")
                w.emit("tournament.registration.opened", () => ({ actor_user_id: actor.user_id }));
              return Promise.resolve();
            });
          }
          return {
            status: 201,
            body: { tournaments: from.tournaments.length, sessions: from.sessions.length },
          };
        }),
      images,
    );
  });
}
