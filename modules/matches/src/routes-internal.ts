/**
 * The owner's API (contracts/matches.md, Internal): the module whose purpose a run serves (the
 * tournament for `tournament_session`) creates the run, changes its settings and keeps its
 * entrants in step with its sign-ups until Lock. Internal paths name their event in `tenant_id`.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { SqlClient } from "@lanstage/kit";
import type { Work } from "./act.js";
import { onRun } from "./act.js";
import { openLobby } from "./discord.js";
import { cancel } from "./effects.js";
import { conflict, invalid, notFound } from "./errors.js";
import { OWNERS, idempotent, inTenant, owner, writeRun } from "./http.js";
import type { AppDeps } from "./http.js";
import { preview } from "./preview.js";
import { MODES, carried, readSettings } from "./settings.js";
import { insertRunSteps, resetRunSteps } from "./steps.js";
import { loadRun, newId } from "./store.js";
import type { Actor, Person } from "./types.js";
import { body, nullableStr, oneOf, person, str } from "./validate.js";
import type { Body } from "./validate.js";
import { runView } from "./view.js";

const BASE = "/internal/matches/runs";
type Q = { Querystring: { tenant_id?: string; owner_id?: string; team_sizes?: string } };
type RunQ = Q & { Params: { run: string } };

function gameOf(b: Body): { id: string | null; name: string; key: string } {
  const g = b.game;
  if (typeof g !== "object" || g === null || Array.isArray(g))
    throw invalid("game", "must be {id, name}");
  const game = g as Body;
  const name = str(game, "name", { max: 100 }) as string;
  const id = nullableStr(game, "id", 100) ?? null;
  return { id, name, key: id ?? `name:${name.toLowerCase()}` };
}

function entrantsOf(b: Body): Person[] {
  const list = b.entrants ?? [];
  if (!Array.isArray(list) || list.length > 256)
    throw invalid("entrants", "must be a list of at most 256 people");
  const people = list.map((p, i) => person(p, `entrants[${i}]`));
  const users = people.map((p) => p.user_id).filter((u) => u !== null);
  if (new Set(users).size !== users.length) throw invalid("entrants", "names a user twice");
  return people;
}

/**
 * One person in two lists: the same user, or the same Discord id where either side has no user
 * yet (someone signed up from Discord alone, who signs in later, stays the same entrant).
 */
const sameOne = (a: Person, b: Person) =>
  a.user_id !== null && b.user_id !== null
    ? a.user_id === b.user_id
    : a.discord_user_id !== null && a.discord_user_id === b.discord_user_id;

/** Replaces the run's entrants with the owner's list: kept ones keep their id and place. */
async function syncEntrants(w: Work, people: Person[]): Promise<void> {
  const keep = new Set<string>();
  let position = Math.max(0, ...w.r.entrants.map((e) => e.position));
  for (const p of people) {
    const found = w.r.entrants.find((e) => !keep.has(e.id) && sameOne(e, p));
    if (found) {
      keep.add(found.id);
      await w.c.query(
        `UPDATE matches_entrants SET name = $2, discord_user_id = $3, user_id = $4 WHERE id = $1`,
        [found.id, p.name, p.discord_user_id, p.user_id],
      );
      continue;
    }
    position += 1;
    const id = newId("en");
    keep.add(id);
    await w.c.query(
      `INSERT INTO matches_entrants (run_id, id, user_id, discord_user_id, name, position) VALUES ($1, $2, $3, $4, $5, $6)`,
      [w.r.run.id, id, p.user_id, p.discord_user_id, p.name, position],
    );
  }
  const gone = w.r.entrants.filter((e) => !keep.has(e.id)).map((e) => e.id);
  if (gone.length > 0) await w.c.query(`DELETE FROM matches_entrants WHERE id = ANY($1)`, [gone]);
}

function owns(w: Work, actor: Actor): void {
  if (w.r.run.owner_module !== actor.service) throw notFound("run");
}

const setupOnly = (w: Work) => {
  if (w.r.run.state !== "setup") throw conflict("run_locked", "The run is locked.");
};

export function internalRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.post<Q>(BASE, async (request, reply) =>
    inTenant(deps, request, async () => {
      const actor = owner(request);
      const b = body(request);
      const purpose = oneOf(b, "purpose", Object.keys(OWNERS), "tournament_session");
      if (OWNERS[purpose] !== actor.service)
        throw conflict("not_owner", `Only ${OWNERS[purpose] ?? "its owner"} runs ${purpose}.`);
      const mode = oneOf(b, "mode", MODES, "one_match");
      const settings = readSettings(mode, b);
      const game = gameOf(b);
      const ownerId = nullableStr(b, "owner_id", 100) ?? null;
      const people = entrantsOf(b);
      return idempotent(deps, request, reply, actor, async (c) => {
        const id = newId("run");
        await c
          .query(
            `INSERT INTO matches_runs (id, purpose, owner_module, owner_id, game_id, game_name, game_key, mode, settings, state, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'setup', $10)`,
            [
              id,
              purpose,
              actor.service,
              ownerId,
              game.id,
              game.name,
              game.key,
              mode,
              JSON.stringify(settings),
              deps.now(),
            ],
          )
          .catch((err: unknown) => {
            if ((err as { code?: string }).code === "23505")
              throw conflict("owner_id_taken", "That owner_id has a run.");
            throw err;
          });
        await insertRunSteps(c, id, settings);
        const done = await onRun(deps, c, id, actor, async (w) => {
          await syncEntrants(w, people);
          w.emit("matches.run.created");
        });
        return { status: 201, body: { run: runView(done.run) } };
      });
    }),
  );

  app.get<Q>(BASE, async (request) =>
    inTenant(deps, request, async () => {
      const actor = owner(request);
      const ids = await deps.db.tenant(async (c) => {
        const { rows } = await c.query(
          `SELECT id FROM matches_runs WHERE owner_module = $1 AND ($2::text IS NULL OR owner_id = $2)
           ORDER BY created_at DESC LIMIT 200`,
          [actor.service, request.query.owner_id ?? null],
        );
        return (rows as { id: string }[]).map((x) => x.id);
      });
      const runs = [];
      for (const id of ids) runs.push(runView(await ownRun(deps, id, actor)));
      return { runs };
    }),
  );

  app.get<RunQ>(`${BASE}/:run`, async (request) =>
    inTenant(deps, request, async () => ({
      run: runView(await ownRun(deps, request.params.run, owner(request))),
    })),
  );

  app.get<RunQ>(`${BASE}/:run/preview`, async (request) =>
    inTenant(deps, request, async () => {
      const r = await ownRun(deps, request.params.run, owner(request));
      const raw = request.query.team_sizes;
      const sizes = raw === undefined ? [r.run.settings.team_size] : raw.split(",").map(Number);
      if (sizes.length > 8 || !sizes.every((n) => Number.isInteger(n) && n >= 1 && n <= 16)) {
        throw invalid("team_sizes", "up to 8 sizes from 1 to 16");
      }
      return preview(r.entrants.length, r.run.settings, sizes);
    }),
  );

  const ownerWrite = (
    method: "PATCH" | "PUT" | "POST",
    path: string,
    fn: (w: Work, b: Body) => Promise<void>,
  ) => {
    app.route<RunQ>({
      method,
      url: `${BASE}/:run${path}`,
      handler: async (request: FastifyRequest<RunQ>, reply) =>
        inTenant(deps, request, async () => {
          const actor = owner(request);
          const b = body(request);
          return writeRun(deps, request, reply, actor, request.params.run, async (w) => {
            owns(w, actor);
            await fn(w, b);
          });
        }),
    });
  };

  // Settings, the mode and the game, before Lock. A new team size or mode drops the teams.
  ownerWrite("PATCH", "", async (w, b) => {
    setupOnly(w);
    const run = w.r.run;
    const mode = b.mode === undefined ? run.mode : oneOf(b, "mode", MODES, run.mode);
    const settings = readSettings(mode, b, carried(run.settings, run.mode, mode));
    const game = b.game === undefined ? null : gameOf(b);
    const reshaped = mode !== run.mode || settings.team_size !== run.settings.team_size;
    await w.c.query(
      `UPDATE matches_runs SET mode = $2, settings = $3, game_id = COALESCE($4, game_id), game_name = COALESCE($5, game_name),
         game_key = COALESCE($6, game_key), seeding = CASE WHEN $7 THEN NULL ELSE seeding END WHERE id = $1`,
      [
        run.id,
        mode,
        JSON.stringify(settings),
        game?.id ?? null,
        game?.name ?? null,
        game?.key ?? null,
        reshaped,
      ],
    );
    if (reshaped) {
      await w.c.query(`DELETE FROM matches_teams WHERE run_id = $1`, [run.id]);
      await w.c.query(
        `UPDATE matches_steps SET state = 'pending', taken_by_user_id = NULL, taken_by_name = NULL, taken_at = NULL
         WHERE run_id = $1 AND scope = '' AND step IN ('make_teams', 'announce')`,
        [run.id],
      );
    }
    await resetRunSteps(w.c, run.id, settings);
    w.emit("matches.run.changed", { changed: Object.keys(b).sort() });
  });

  // The sign-ups as they are now; latecomers until Lock (design section 5).
  ownerWrite("PUT", "/entrants", async (w, b) => {
    setupOnly(w);
    await syncEntrants(w, entrantsOf(b));
    w.emit("matches.run.changed", { changed: ["entrants"] });
  });

  // The owner's session went (removed, or cancelled on its side): its run and rooms go too.
  ownerWrite("POST", "/cancel", async (w, b) => {
    await cancel(w, nullableStr(b, "reason", 500) ?? null);
  });

  // The lobby opens by itself at about T−15: the owner's schedule calls this.
  ownerWrite("POST", "/lobby", async (w) => {
    await openLobby(w, deps.language);
  });
}

async function ownRun(deps: AppDeps, id: string, actor: Actor) {
  const r = await deps.db.tenant((c: SqlClient) => loadRun(c, id));
  if (r === null || r.run.owner_module !== actor.service) throw notFound("run");
  return r;
}
