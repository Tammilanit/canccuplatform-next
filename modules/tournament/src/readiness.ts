/**
 * `GET /internal/tournament/readiness` (contracts/tournament.md, Readiness, for admin; #1602): what
 * admin's "Before the doors open" asks of the tournament. Each session still to play has its game
 * in the catalogue (one ignored or merged in Games has no cover on the screens) and a start still
 * ahead (one in the past never shows as coming in the run of show). An event with no session asks
 * nothing of either: a tournament is optional, and Tournament switched off is not asked at all.
 */
import type { FastifyInstance } from "fastify";
import { onlyAdminReadiness, readinessBody, withTenant } from "@lanstage/kit";
import type { ReadinessCheck } from "@lanstage/kit";
import { installServiceIdentity } from "@lanstage/kit/fastify";
import type { AppDeps } from "./http.js";

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const READ = "tournament.crew.manage";
const FIX = { href: "/tournament/crew", right: "tournament.settings.write" };

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const count = (n: number): string => upper(WORDS[n] ?? String(n));

function names(list: readonly string[]): string {
  const all = [...list];
  const last = all.pop() ?? "";
  return `${all.length > 0 ? `${all.join(", ")} and ` : ""}${last}.`;
}

interface Session {
  name: string;
  game_id: string | null;
  starts_at: Date;
}

/** Sessions whose game is a catalogue game the active catalogue no longer lists. */
export function gamesCheck(
  sessions: readonly Session[],
  active: Set<string> | null,
): ReadinessCheck {
  // A games module that does not answer (or Games switched off) can refuse no session.
  const gone = active === null ? [] : sessions.filter((s) => s.game_id !== null && !active.has(s.game_id)); // prettier-ignore
  const [one] = gone;
  return {
    id: "tournament.games",
    name: "tournament games",
    severity: "minor",
    ready: gone.length === 0,
    text:
      gone.length === 0
        ? "Every session has its game"
        : one !== undefined && gone.length === 1
          ? `${one.name} has a game that is not in Games`
          : `${count(gone.length)} sessions have a game that is not in Games`,
    why:
      gone.length === 0
        ? ""
        : gone.length === 1
          ? "It was ignored or merged there, so the screens show no cover for it."
          : names(gone.map((s) => s.name)),
    read_right: READ,
    fix: { ...FIX, label: "Pick the games" },
  };
}

/** Sessions still to play whose start is already behind `now`. */
export function timesCheck(sessions: readonly Session[], now: Date): ReadinessCheck {
  const past = sessions.filter((s) => s.starts_at.getTime() < now.getTime());
  const [one] = past;
  return {
    id: "tournament.times",
    name: "tournament times",
    severity: "minor",
    ready: past.length === 0,
    text:
      past.length === 0
        ? "Every session has a time ahead"
        : one !== undefined && past.length === 1
          ? `${one.name} starts in the past`
          : `${count(past.length)} sessions start in the past`,
    why:
      past.length === 0
        ? ""
        : past.length === 1
          ? "The run of show never shows it as coming: move it to the event's days."
          : names(past.map((s) => s.name)),
    read_right: READ,
    fix: { ...FIX, label: "Fix the times" },
  };
}

type Query = { Querystring: { tenant_id?: string } };

export function readinessRoutes(app: FastifyInstance, deps: AppDeps): void {
  void app.register((scope, _opts, done) => {
    installServiceIdentity(scope, deps.service, { prefix: "/internal/tournament/" });
    scope.get<Query>("/internal/tournament/readiness", async (request, reply) => {
      onlyAdminReadiness(request.service);
      const id = request.query.tenant_id ?? "";
      const ctx = id === "" ? null : await deps.tenants.byId(id);
      if (ctx === null)
        return reply.code(404).send({ error: { code: "not_found", message: "No such event." } });
      const [rows, catalogue] = await Promise.all([
        withTenant(ctx.tenant_id, () =>
          deps.db.tenant(async (c) => {
            const { rows } = await c.query(
              `SELECT game_id, game_name, label, starts_at FROM tournament_sessions
               WHERE status IN ('scheduled', 'registration_open', 'registration_closed')
               ORDER BY starts_at, id`,
              [],
            );
            return rows;
          }),
        ),
        deps.games.catalogue(ctx.tenant_id).catch(() => null),
      ]);
      const sessions = rows.map((r) => ({
        name: r.label === "" ? (r.game_name as string) : `${r.game_name as string} ${r.label as string}`, // prettier-ignore
        game_id: (r.game_id as string | null) ?? null,
        starts_at: r.starts_at as Date,
      }));
      const active = catalogue === null ? null : new Set(catalogue.map((g) => g.id));
      return readinessBody([gamesCheck(sessions, active), timesCheck(sessions, deps.now())]);
    });
    done();
  });
}
