/**
 * The player's own reads (contracts/tournament.md, My sessions): every session by day in the
 * event's zone, with what the caller did about each, closing chips and overlap warnings (E10).
 */
import type { FastifyInstance } from "fastify";
import type { SqlClient } from "@lanstage/kit";
import { member, tenantOf } from "./http.js";
import type { AppDeps } from "./http.js";
import { mustSession } from "./store.js";
import type { Loaded } from "./store.js";
import { timingOf } from "./timings.js";
import { sessionView } from "./views.js";
import { playRoutes } from "./routes-me-play.js";

const MINUTE = 60_000;
/** A bracket or rounds session without an end counts this long for overlaps (screen.md's peak rule does the same). */
const DEFAULT_LENGTH_MINUTES = 60;

const dayOf = (d: Date, zone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

const span = (l: Loaded): [number, number] => {
  const start = new Date(l.s.starts_at).getTime();
  // One match lasts its match length: a heat of 20 minutes does not clash with what starts after.
  const length = l.s.mode === "one_match" ? l.s.settings.match_minutes : DEFAULT_LENGTH_MINUTES;
  const end = l.s.ends_at === null ? start + length * MINUTE : new Date(l.s.ends_at).getTime();
  return [start, end];
};

const ahead = (l: Loaded) => l.s.status !== "finished" && l.s.status !== "cancelled";

export async function mySessions(c: SqlClient, userId: string, zone: string, now: Date) {
  const { rows } = await c.query(
    `SELECT id FROM tournament_sessions WHERE status <> 'cancelled' OR id IN (SELECT session_id FROM tournament_registrations WHERE user_id = $1)
     ORDER BY starts_at, id LIMIT 500`,
    [userId],
  );
  const all: Loaded[] = [];
  for (const { id } of rows as { id: string }[]) all.push(await mustSession(c, id));
  const interests = new Set(
    (
      await c.query(`SELECT session_id FROM tournament_interests WHERE user_id = $1`, [userId])
    ).rows.map((r) => (r as { session_id: string }).session_id),
  );
  const asks = new Map(
    (
      await c.query(`SELECT session_id, state FROM tournament_join_requests WHERE user_id = $1`, [
        userId,
      ])
    ).rows.map((r) => [(r as { session_id: string }).session_id, (r as { state: string }).state]),
  );
  const mine = all.filter((l) => l.registrations.some((r) => r.user_id === userId));
  const days = new Map<string, unknown[]>();
  for (const l of all) {
    const reg = l.registrations.find((r) => r.user_id === userId);
    const [a, b] = span(l);
    const closes = new Date(
      l.s.registration_reopened_until ?? l.s.registration_closes_at,
    ).getTime();
    const lastCall = timingOf(l.t.settings, "last_call_minutes") * MINUTE;
    const item = {
      session: sessionView(l),
      registered: reg !== undefined,
      state: reg?.state ?? null,
      interest: interests.has(l.s.id),
      join_request: asks.get(l.s.id) ?? null,
      closing_soon:
        l.s.status === "registration_open" &&
        closes - now.getTime() <= lastCall &&
        closes > now.getTime(),
      // Only sessions still ahead clash: a finished one is no warning (E10).
      overlaps: (ahead(l) ? mine : [])
        .filter((o) => o.s.id !== l.s.id && ahead(o))
        .filter((o) => {
          const [x, y] = span(o);
          return x < b && a < y;
        })
        .map((o) => o.s.id),
    };
    const day = dayOf(new Date(l.s.starts_at), zone);
    days.set(day, [...(days.get(day) ?? []), item]);
  }
  return [...days].map(([date, sessions]) => ({ date, sessions }));
}

export function meRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get("/api/tournament/me/sessions", async (request) => {
    const session = await member(deps, request, "/tournament/");
    const zone = tenantOf(request).time_zone;
    return { days: await deps.db.tenant((c) => mySessions(c, session.userId, zone, deps.now())) };
  });
  playRoutes(app, deps);
}
