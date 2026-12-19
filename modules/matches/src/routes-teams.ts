/** The team maker's and the seeding's API (crew, before Lock). */
import { rng_from_seed } from "@lanstage/tourney-core";
import type { FastifyInstance } from "fastify";
import type { Work } from "./act.js";
import { checkSeeding, newSeed } from "./bracket.js";
import { conflict, invalid } from "./errors.js";
import { MANAGE, checkWritable, crew, writeRun } from "./http.js";
import type { AppDeps } from "./http.js";
import { claimRunner } from "./runner.js";
import { BASE } from "./routes-runs.js";
import { buildTeams, checkTeamsOpen, keepApart, pin, place, swap } from "./teams.js";
import { body, bool, idList, nullableStr, oneOf, str } from "./validate.js";
import type { Body } from "./validate.js";

export function teamRoutes(app: FastifyInstance, deps: AppDeps): void {
  const teamWrite = (path: string, fn: (w: Work, b: Body) => Promise<void>, teams = true) => {
    app.post<{ Params: { run: string } }>(`${BASE}/:run/${path}`, async (request, reply) => {
      checkWritable(request);
      const actor = await crew(deps, request, MANAGE);
      const b = body(request);
      return writeRun(deps, request, reply, actor, request.params.run, async (w) => {
        await claimRunner(w);
        if (teams) checkTeamsOpen(w.r);
        await fn(w, b);
      });
    });
  };

  // Re-roll: random, or the core's balance suggestion from earlier results (design section 8).
  teamWrite("teams/build", async (w, b) => {
    const how = oneOf(b, "how", ["random", "balanced"], "balanced");
    await buildTeams(w, how === "balanced", rng_from_seed(newSeed()));
  });
  teamWrite("teams/swap", async (w, b) => {
    const [a, c] = idList(b, "entrant_ids", 2);
    if (a === undefined || c === undefined) throw invalid("entrant_ids", "two ids");
    await swap(w, a, c);
  });
  teamWrite("teams/place", async (w, b) => {
    await place(w, str(b, "entrant_id") as string, nullableStr(b, "team_id", 100) ?? null);
  });
  teamWrite("teams/pin", async (w, b) => {
    await pin(w, str(b, "entrant_id") as string, bool(b, "pinned", true));
  });
  teamWrite("keep-apart", async (w, b) => {
    await keepApart(w, b.pairs);
  });
  // The crew's seed order (D13): every side once, before Lock.
  teamWrite(
    "seeding",
    async (w, b) => {
      if (w.r.run.state !== "setup")
        throw conflict("run_locked", "The run is locked: the seeds are drawn.");
      const order = b.side_ids === null ? null : idList(b, "side_ids");
      if (order !== null) checkSeeding(w.r, order);
      await w.c.query(`UPDATE matches_runs SET seeding = $2 WHERE id = $1`, [
        w.r.run.id,
        order === null ? null : JSON.stringify(order),
      ]);
      w.emit("matches.run.changed", { changed: ["seeding"] });
    },
    false,
  );
}
