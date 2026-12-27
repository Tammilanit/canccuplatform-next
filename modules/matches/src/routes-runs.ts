/** The crew's API for a run: read it, run it, take and undo its steps, and the knobs after Lock. */
import type { FastifyInstance } from "fastify";
import type { Work } from "./act.js";
import { nextRound } from "./bracket.js";
import { openLobby, request, resendMessage } from "./discord.js";
import { cancel, delay, restart, takeMatchStep, takeRunStep, undoRunStep } from "./effects.js";
import { conflict, invalid, notFound } from "./errors.js";
import { MANAGE, READ, checkWritable, crew, writeRun } from "./http.js";
import type { AppDeps } from "./http.js";
import { preview } from "./preview.js";
import { claimRunner, runIt } from "./runner.js";
import { loadRun } from "./store.js";
import { lastPairs, strengths } from "./strength.js";
import { together } from "./teams.js";
import { body, bool, int, nullableStr, str } from "./validate.js";
import type { Body } from "./validate.js";
import { runView } from "./view.js";

type RunParams = { Params: { run: string } };

export const BASE = "/api/matches/runs";

/** Reads one run in the request's tenant, or 404. */
export async function readRun(deps: AppDeps, id: string) {
  const r = await deps.db.tenant((c) => loadRun(c, id));
  if (r === null) throw notFound("run");
  return r;
}

export function runRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get<{ Querystring: { owner_id?: string } }>(BASE, async (request) => {
    await crew(deps, request, READ);
    const owner = request.query.owner_id;
    const ids = await deps.db.tenant(async (c) => {
      const { rows } = await c.query(
        `SELECT id FROM matches_runs WHERE ($1::text IS NULL OR owner_id = $1) ORDER BY created_at DESC LIMIT 200`,
        [owner ?? null],
      );
      return (rows as { id: string }[]).map((x) => x.id);
    });
    const runs = [];
    for (const id of ids) runs.push(runView(await readRun(deps, id)));
    return { runs };
  });

  app.get<RunParams>(`${BASE}/:run`, async (request) => {
    await crew(deps, request, READ);
    return { run: runView(await readRun(deps, request.params.run)) };
  });

  // The team maker's extras: each player's strength, pairs that share a team, last time's pairs.
  app.get<RunParams>(`${BASE}/:run/team-maker`, async (request) => {
    await crew(deps, request, READ);
    return deps.db.tenant(async (c) => {
      const r = await loadRun(c, request.params.run);
      if (r === null) throw notFound("run");
      const s = await strengths(c, r);
      return {
        strengths: Object.fromEntries([...s.byEntrant].map(([id, v]) => [id, Math.round(v)])),
        known: [...s.known],
        team_strengths: Object.fromEntries(
          r.teams.map((t) => [
            t.id,
            Math.round(t.members.reduce((a, m) => a + (s.byEntrant.get(m.entrant_id) ?? 0), 0)),
          ]),
        ),
        together: together(r),
        suggested_apart: await lastPairs(c, r),
        revision: r.run.revision,
      };
    });
  });

  app.get<RunParams & { Querystring: { team_sizes?: string } }>(
    `${BASE}/:run/preview`,
    async (request) => {
      await crew(deps, request, READ);
      const r = await readRun(deps, request.params.run);
      return preview(
        r.entrants.length,
        r.run.settings,
        teamSizes(request.query.team_sizes, r.run.settings.team_size),
      );
    },
  );

  app.get<RunParams>(`${BASE}/:run/rosters`, async (request) => {
    await crew(deps, request, READ);
    return deps.db.tenant(async (c) => {
      if ((await loadRun(c, request.params.run)) === null) throw notFound("run");
      const { rows } = await c.query(
        `SELECT id, kind, source, captured_at, rows FROM matches_rosters WHERE run_id = $1 ORDER BY captured_at, id`,
        [request.params.run],
      );
      return { rosters: rows };
    });
  });

  // Every write below: a crew member's, on a writable event, idempotent, under the run's lock.
  const crewWrite = (
    path: string,
    fn: (w: Work, b: Body, p: Record<string, string>) => Promise<unknown>,
    method: "POST" | "DELETE" = "POST",
  ) => {
    app.route<{ Params: Record<string, string> }>({
      method,
      url: path,
      handler: async (request, reply) => {
        checkWritable(request);
        const actor = await crew(deps, request, MANAGE);
        const b = method === "POST" ? body(request) : {};
        return writeRun(deps, request, reply, actor, request.params.run ?? "", (w) =>
          fn(w, b, request.params),
        );
      },
    });
  };

  // "Run this session" and take-over: the answer says who held it (`previous`).
  crewWrite(`${BASE}/:run/runner`, async (w, b) => runIt(w, null, bool(b, "take_over", false)));
  crewWrite(`${BASE}/:run/matches/:match/runner`, async (w, b, p) =>
    runIt(w, p.match as string, bool(b, "take_over", false)),
  );

  crewWrite(`${BASE}/:run/steps/:step`, async (w, _b, p) => {
    await claimRunner(w);
    await takeRunStep(w, p.step as string);
  });
  crewWrite(
    `${BASE}/:run/steps/:step`,
    async (w, _b, p) => {
      await claimRunner(w);
      await undoRunStep(w, p.step as string);
    },
    "DELETE",
  );
  crewWrite(`${BASE}/:run/matches/:match/steps/:step`, async (w, _b, p) => {
    await claimRunner(w, p.match);
    await takeMatchStep(w, p.match as string, p.step as string);
  });

  crewWrite(`${BASE}/:run/rounds`, async (w) => {
    await claimRunner(w);
    const opened = await nextRound(w);
    w.emit("matches.round.opened", { round_number: opened.number });
  });

  crewWrite(`${BASE}/:run/cancel`, async (w, b) => {
    await claimRunner(w);
    await cancel(w, nullableStr(b, "reason", 500) ?? null);
  });
  crewWrite(`${BASE}/:run/delay`, async (w, b) => {
    await claimRunner(w);
    await delay(w, int(b, "minutes", 1, 240));
  });
  crewWrite(`${BASE}/:run/restart`, async (w, b) => {
    const match = nullableStr(b, "match_id", 100) ?? null;
    await claimRunner(w, match ?? undefined);
    await restart(w, match);
  });

  crewWrite(`${BASE}/:run/lobby`, async (w) => {
    await openLobby(w, deps.language);
  });
  crewWrite(`${BASE}/:run/messages`, async (w, b) => {
    await claimRunner(w);
    await resendMessage(w, str(b, "entrant_id") as string);
  });
  // "Ask the bot again" (E3): the same request, sent once more.
  crewWrite(`${BASE}/:run/requests/:request/retry`, async (w, _b, p) => {
    const q = w.r.requests.find((x) => x.id === p.request);
    if (q === undefined) throw notFound("request");
    if (w.r.run.state === "cancelled" && q.kind !== "release")
      throw conflict("run_cancelled", "The run was cancelled.");
    await request(w, q.kind, q.payload, q.match_id, q.id);
  });
}

function teamSizes(raw: string | undefined, fallback: number): number[] {
  if (raw === undefined) return [fallback];
  const sizes = raw.split(",").map((x) => Number(x));
  if (sizes.length > 8 || !sizes.every((n) => Number.isInteger(n) && n >= 1 && n <= 16)) {
    throw invalid("team_sizes", "up to 8 sizes from 1 to 16");
  }
  return sizes;
}
