/**
 * The scoring API of one match (contracts/tournament.md, Scoring): the sheet, the game master's
 * decisions, a preview of decisions not saved, and Score ready. Right `tournament.crew.manage`,
 * where admin may be reached. Linking a screenshot name to a person remembers it as their in-game
 * name for the game (per person, per game), so the next screenshot matches by itself.
 */
import type { FastifyInstance } from "fastify";
import type { SqlClient } from "@lanstage/kit";
import { conflict, invalid } from "./errors.js";
import { CREW, checkWritable, crew, idempotent, tenantOf } from "./http.js";
import type { AppDeps } from "./http.js";
import { asPerson } from "./pages/kit.js";
import { scoreReady } from "./score-ready.js";
import { retryOwnScreens } from "./screen-register.js";
import { decisionsOf, gameKey, matchCtx, peopleOf, screensOf, scoringView } from "./scoring.js";
import type { MatchCtx } from "./scoring.js";
import { decisionsFrom } from "./scoring-input.js";
import { nameKey } from "./scoring-sheet.js";
import type { Decisions } from "./scoring-sheet.js";
import { body } from "./validate.js";

type P = { Params: { session: string; match: string } };
const BASE = "/api/tournament/sessions/:session/matches/:match/scoring";

async function saveSheet(c: SqlClient, ctx: MatchCtx, d: Decisions, userId: string, now: Date) {
  await c.query(
    `INSERT INTO tournament_sheets (match_id, session_id, decisions, updated_at, updated_by_user_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (tenant_id, match_id) DO UPDATE SET decisions = EXCLUDED.decisions,
       updated_at = EXCLUDED.updated_at, updated_by_user_id = EXCLUDED.updated_by_user_id`,
    [ctx.matchId, ctx.l.s.id, JSON.stringify(d), now, userId],
  );
}

/**
 * A new link is the person's name in this game from now on; the name is no one else's. A removed
 * link was wrong: the name it remembered goes too, or the next screenshot matches them again.
 * A name's key is `nameKey`'s, written by the code beside the name and matched as stored, never
 * by SQL's lower() (migration 012).
 */
async function rememberNames(
  c: SqlClient,
  ctx: MatchCtx,
  before: Decisions,
  after: Decisions,
  now: Date,
) {
  const shown = new Map(
    (await screensOf(c, ctx.matchId))
      .flatMap((s) => s.read?.players ?? [])
      .map((p) => [nameKey(p.name), p.name] as const),
  );
  const game = gameKey(ctx.l);
  const { rows } = await c.query(
    `SELECT user_id, name_key FROM tournament_game_names WHERE game_key = $1`,
    [game],
  );
  // Kept in step with the table while the links are handled: one PUT may pass a name on and give
  // its old holder a new one, and a stale row would then drop the name just saved.
  let known = rows as { user_id: string; name_key: string }[];
  const drop = async (users: string[]) => {
    if (users.length === 0) return;
    await c.query(
      `DELETE FROM tournament_game_names WHERE game_key = $1 AND user_id = ANY($2::text[])`,
      [game, users],
    );
    known = known.filter((k) => !users.includes(k.user_id));
  };
  for (const [name, user] of Object.entries(before.links))
    if (after.links[name] === undefined)
      await drop(
        known.filter((k) => k.user_id === user && k.name_key === name).map((k) => k.user_id),
      );
  for (const [name, user] of Object.entries(after.links)) {
    if (before.links[name] === user) continue;
    await drop(
      known.filter((k) => k.user_id !== user && k.name_key === name).map((k) => k.user_id),
    );
    const shownName = shown.get(name) ?? name;
    await c.query(
      `INSERT INTO tournament_game_names (user_id, game_key, name, name_key, linked_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id, user_id, game_key)
       DO UPDATE SET name = EXCLUDED.name, name_key = EXCLUDED.name_key, linked_at = EXCLUDED.linked_at`,
      [user, game, shownName, name, now],
    );
    known = [...known.filter((k) => k.user_id !== user), { user_id: user, name_key: name }];
  }
}

export function scoringRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get<P>(BASE, async (request) => {
    const session = await crew(deps, request, [CREW]);
    // The viewer's screens matches has not taken yet, first: the sheet then shows them as they end.
    await retryOwnScreens(deps, asPerson(request), session.userId);
    const tenant = tenantOf(request).tenant_id;
    return deps.db.tenant(async (c) => {
      const ctx = await matchCtx(deps, c, tenant, request.params.session, request.params.match);
      const { decisions, published } = await decisionsOf(c, ctx);
      return scoringView(deps, c, ctx, asPerson(request), decisions, published);
    });
  });

  // Each field given replaces that part of the sheet; the answer is the sheet with its preview.
  app.put<P>(BASE, async (request) => {
    checkWritable(request);
    const session = await crew(deps, request, [CREW]);
    const tenant = tenantOf(request).tenant_id;
    const b = body(request);
    return deps.db.tenant(async (c) => {
      const ctx = await matchCtx(
        deps,
        c,
        tenant,
        request.params.session,
        request.params.match,
        true,
      );
      const { decisions, published } = await decisionsOf(c, ctx);
      if (published !== null || ctx.m.state === "scored")
        throw conflict("match_scored", "The match is scored: a change now is a correction.");
      const next = decisionsFrom(b, decisions, {
        kind: ctx.kind,
        sides: ctx.m.sides.map((s) => s.side_id),
      });
      // A name linked to someone outside the match would become their in-game name for the game.
      const people = await peopleOf(deps, ctx, asPerson(request));
      for (const [name, user] of Object.entries(next.links))
        if (decisions.links[name] !== user && !people.has(user))
          throw invalid(`links.${name}`, "must be a person of this match");
      await saveSheet(c, ctx, next, session.userId, deps.now());
      await rememberNames(c, ctx, decisions, next, deps.now());
      return scoringView(deps, c, ctx, asPerson(request), next, null);
    });
  });

  // The preview of decisions not saved: nothing is kept.
  app.post<P>(`${BASE}/preview`, async (request) => {
    await crew(deps, request, [CREW]);
    const tenant = tenantOf(request).tenant_id;
    const b = body(request);
    return deps.db.tenant(async (c) => {
      const ctx = await matchCtx(deps, c, tenant, request.params.session, request.params.match);
      const { decisions, published } = await decisionsOf(c, ctx);
      const next = decisionsFrom(b, decisions, {
        kind: ctx.kind,
        sides: ctx.m.sides.map((s) => s.side_id),
      });
      const view = await scoringView(deps, c, ctx, asPerson(request), next, published);
      return { rows: view.rows, preview: view.preview, open: view.open };
    });
  });

  // A double tap waits on the first and gets its answer: the step is pressed once.
  app.post<P>(`${BASE}/ready`, async (request, reply) => {
    checkWritable(request);
    const session = await crew(deps, request, [CREW]);
    const who = asPerson(request);
    const p = request.params;
    const tenant = tenantOf(request).tenant_id;
    return idempotent(deps, request, reply, `user:${session.userId}`, async (c) => {
      await scoreReady(deps, request, who, p.session, p.match, session.userId);
      await deps.outbox.flush();
      const ctx = await matchCtx(deps, c, tenant, p.session, p.match);
      const { decisions, published } = await decisionsOf(c, ctx);
      return { status: 200, body: await scoringView(deps, c, ctx, who, decisions, published) };
    });
  });
}
