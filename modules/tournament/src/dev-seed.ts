/**
 * The demo event's cup on the dev server (O7): `events/demo/tournament.yaml`'s tournaments and
 * sessions, made through the module's own steps (each session with its run in matches and its
 * `tournament.session.added`), so the screens, the agenda and the hub see an ordinary tournament.
 * Only into an event with no tournament: never over work made by hand. Times count from the run.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import type { Games } from "./games.js";
import type { AppDeps } from "./http.js";
import { insertSession, readNewSession } from "./sessions.js";
import { DEFAULT_SETTINGS, SCHEDULE, newId, onSession } from "./store.js";

export class Refused extends Error {}

interface CupSession extends Record<string, unknown> {
  game: string;
  starts_in_minutes: number;
}
export interface Cup {
  tournaments: { name: string; sessions: CupSession[] }[];
}

export async function demoCup(dir: string): Promise<Cup> {
  return parse(await readFile(join(dir, "tournament.yaml"), "utf8")) as Cup;
}

const MINUTE = 60_000;

export async function seedDemoCup(
  deps: Pick<AppDeps, "db" | "outbox" | "matches" | "now">,
  tenant: string,
  cup: Cup,
): Promise<string[]> {
  const said = await deps.db.tenant(async (c) => {
    const { rows } = await c.query(`SELECT 1 FROM tournament_tournaments LIMIT 1`, []);
    if (rows.length > 0) return ["the event has a tournament: nothing changed"];
    const out: string[] = [];
    for (const [i, t] of cup.tournaments.entries()) {
      const id = newId("tn");
      await c.query(
        `INSERT INTO tournament_tournaments (id, name, is_default, settings, created_at) VALUES ($1, $2, $3, $4, $5)`,
        [id, t.name, i === 0, JSON.stringify(DEFAULT_SETTINGS), deps.now()],
      );
      for (const s of t.sessions) {
        const { game, starts_in_minutes: inMinutes, ...rest } = s;
        // The demo runs offline: its games are names, with no catalogue and no art search.
        const offline: Games = {
          catalogue: () => Promise.resolve(null),
          art: () => Promise.resolve(null),
        };
        const n = await readNewSession(
          { ...deps, games: offline } as AppDeps,
          "",
          {
            ...rest,
            game: { id: null, name: game },
            starts_at: new Date(deps.now().getTime() + inMinutes * MINUTE).toISOString(),
          },
          id,
          newId("ts"),
        );
        await insertSession(deps as AppDeps, c, tenant, n, `demo-cup-${n.id}`.slice(0, 64));
        await onSession(deps, c, n.id, SCHEDULE, (w) => {
          w.emit("tournament.session.added", () => ({ actor_user_id: null }));
          if (w.l.s.status === "registration_open")
            w.emit("tournament.registration.opened", () => ({ actor_user_id: null }));
          return Promise.resolve();
        });
      }
      out.push(`made ${t.name} with ${String(t.sessions.length)} sessions`);
    }
    return out;
  });
  await deps.outbox.flush();
  return said;
}
