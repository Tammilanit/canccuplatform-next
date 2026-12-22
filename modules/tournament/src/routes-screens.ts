/**
 * Score screens (contracts/tournament.md, Score screens and the reader): uploaded by the crew, or
 * by a player of the match from the hub (D26 B); the side it is sent from decides which (#1036).
 * Re-encoded without metadata and kept on the files volume within the event's quota, then
 * registered with matches as the same screenshot (its `file` is `tournament/screens/<id>`,
 * screen-register.ts). The crew's count at once; a player's is a draft until the game master adds
 * it to the merge. The reader drafts a read of one on the crew's press; nothing counts until Score
 * ready.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { SqlClient } from "@lanstage/kit";
import { conflict, notFound } from "./errors.js";
import { keepFile, stageFile } from "./file-drops.js";
import { keyOf, restate } from "./idempotency.js";
import {
  CREW,
  checkWritable,
  crew,
  idempotentAnswer,
  keyFor,
  member,
  send,
  signedIn,
  storedAnswer,
  tenantOf,
} from "./http.js";
import type { AppDeps } from "./http.js";
import { crewOk } from "./matches-client.js";
import { asPerson } from "./pages/kit.js";
import { cleanPhoto, readPhoto } from "./photos.js";
import { ReaderFailed, ReaderKeyRejected } from "./reader.js";
import { noteRead, takeReader } from "./reader-key.js";
import { registerScreen } from "./screen-register.js";
import { decisionsOf, matchCtx, screenView } from "./scoring.js";
import type { MatchCtx, ScreenRow } from "./scoring.js";
import { newId } from "./store.js";
import { oneOf, body } from "./validate.js";

type P = {
  Params: { session: string; match: string; screen: string };
  Querystring: Record<string, unknown>;
};

async function screenOf(c: SqlClient, id: string): Promise<ScreenRow> {
  const { rows } = await c.query(`SELECT * FROM tournament_screens WHERE id = $1`, [id]);
  const s = rows[0] as unknown as ScreenRow | undefined;
  if (s === undefined) throw notFound("score screen");
  return s;
}

/**
 * A scored match's screens change nothing: once the result is published or matches has the match
 * scored, a screen is not sent, read (it would spend one of the day's paid reads, #1207) or decided.
 */
async function refuseScored(c: SqlClient, ctx: MatchCtx): Promise<void> {
  const { published } = await decisionsOf(c, ctx);
  if (published !== null || ctx.m.state === "scored")
    throw conflict("match_scored", "The match is scored.");
}

/**
 * The side the screen is sent from, not who sends it (#1036): crew members play too. `as=crew`
 * (the crew pages) needs the crew right from where admin may be reached; `as=player` (the hub) is a
 * member of the event, the crew's own members included. Unnamed, the caller's rights pick, as
 * before the side was named.
 */
async function uploader(deps: AppDeps, request: FastifyRequest<P>) {
  const q = request.query;
  const isCrew =
    q.as === undefined
      ? (await signedIn(deps, request)).rights.has(CREW)
      : oneOf(q, "as", ["crew", "player"], "player") === "crew";
  if (isCrew) return { session: await crew(deps, request, [CREW]), isCrew };
  return { session: await member(deps, request), isCrew };
}

export function screenRoutes(app: FastifyInstance, deps: AppDeps): void {
  // Our row and file first, committed alone (`registering`); matches hears of the screen after,
  // in a step a retry of the upload takes again (screen-register.ts). No undo in the request.
  app.post<P>(
    "/api/tournament/sessions/:session/matches/:match/score-screens",
    async (request, reply) => {
      checkWritable(request);
      const { session, isCrew } = await uploader(deps, request);
      const clean = await cleanPhoto(request.body, request.headers["content-type"]);
      const who = asPerson(request);
      const tenant = tenantOf(request).tenant_id;
      const p = request.params;
      const caller = `user:${session.userId}`;
      let answer = await storedAnswer(deps, request, caller);
      if (answer === null) {
        // Before anything is reserved or written: a refused upload mostly leaves nothing to drop.
        await deps.db.tenant(async (c) => {
          const ctx = await matchCtx(deps, c, tenant, p.session, p.match);
          await refuseScored(c, ctx);
          const players = ctx.m.sides
            .flatMap((s) => s.entrant_ids)
            .map((e) => ctx.run.entrants.find((x) => x.id === e)?.user_id);
          if (!isCrew && !players.includes(session.userId))
            throw conflict(
              "not_a_player",
              "Only the crew and the match's players send its screenshots.",
            );
        });
        const id = newId("sc");
        const file = `${id}.${clean.ext}`;
        await stageFile(deps, "screens", file, clean.image);
        answer = await idempotentAnswer(deps, request, caller, async (c) => {
          // Again under the session's lock, which Score ready takes: the match may have been
          // scored while the file was written. A refusal leaves the staged file to the sweep.
          await refuseScored(c, await matchCtx(deps, c, tenant, p.session, p.match, true));
          await keepFile(c, "screens", file);
          const { rows } = await c.query(
            `INSERT INTO tournament_screens (id, session_id, match_id, file, bytes, content_type, source,
               uploaded_by_user_id, uploaded_by_name, state, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'registering', $10) RETURNING *`,
            [
              id,
              p.session,
              p.match,
              file,
              clean.image.length,
              clean.type,
              isCrew ? "crew" : "player",
              session.userId,
              session.userName,
              deps.now(),
            ],
          );
          return { status: 201, body: { screen: screenView(rows[0] as unknown as ScreenRow) } };
        });
      }
      const screen = (answer.body as { screen?: { id: string } } | null)?.screen;
      if (answer.status !== 201 || screen === undefined) return send(reply, answer);
      // A refusal is the answer to the upload's retry too: its screen is gone.
      const key = keyOf(request.headers["idempotency-key"]);
      const refusal = await registerScreen(deps, who, screen.id, (c, err) =>
        restate(c, caller, key, { status: err.status, body: err.toBody() }),
      );
      if (refusal !== null) throw refusal;
      // The screen as it stands now: `registering` ("sending…") until matches has it.
      const now = await deps.db.tenant((c) => screenOf(c, screen.id));
      return reply.status(201).send({ screen: screenView(now) });
    },
  );

  // The picture: the crew, or the player who sent it.
  app.get<P>("/api/tournament/score-screens/:screen/image", async (request, reply) => {
    const session = await signedIn(deps, request);
    const s = await deps.db.tenant((c) => screenOf(c, request.params.screen));
    if (s.uploaded_by_user_id !== session.userId) await crew(deps, request, [CREW]);
    const bytes = await readPhoto(deps.files, s.file, "screens");
    return reply.type(s.content_type).header("cache-control", "private, no-store").send(bytes);
  });

  // The reader's draft of one screen: a person checks it on the scoring page.
  app.post<P>("/api/tournament/score-screens/:screen/read", async (request) => {
    checkWritable(request);
    await crew(deps, request, [CREW]);
    const t = tenantOf(request);
    const s = await deps.db.tenant(async (c) => {
      const s = await screenOf(c, request.params.screen);
      if (s.state === "discarded") throw conflict("screen_discarded", "This screen was dismissed.");
      // Not in matches yet, and dropped if it never gets there: no paid read on it.
      if (s.state === "registering")
        throw conflict(
          "screen_registering",
          "This screen is still being sent: read it once it is through.",
        );
      await refuseScored(c, await matchCtx(deps, c, t.tenant_id, s.session_id, s.match_id));
      return s;
    });
    const game = await deps.db.tenant(async (c) => {
      const { rows } = await c.query(`SELECT game_name FROM tournament_sessions WHERE id = $1`, [
        s.session_id,
      ]);
      return (rows[0] as { game_name: string }).game_name;
    });
    // The file first: a read that cannot start must not use one of the day's reads.
    const image = await readPhoto(deps.files, s.file, "screens");
    const taken = await deps.db.tenant((c) => takeReader(c, deps, t.tenant_id, t.time_zone, s.id));
    const started = Date.now();
    let read: ScreenRow | undefined;
    try {
      const { reading, usage } = await taken.reader.scoreScreen(image, s.content_type, game);
      read = await deps.db.tenant(async (c) => {
        await noteRead(
          c,
          taken,
          { outcome: "ok", reason: null, usage, ms: Date.now() - started },
          deps.now(),
        );
        const { rows } = await c.query(
          `UPDATE tournament_screens SET read = $2, read_at = $3 WHERE id = $1 RETURNING *`,
          [s.id, JSON.stringify(reading), deps.now()],
        );
        return rows[0] as unknown as ScreenRow | undefined;
      });
    } catch (err) {
      const outcome =
        err instanceof ReaderKeyRejected
          ? "rejected"
          : err instanceof ReaderFailed
            ? err.reason
            : "failed";
      await deps.db.tenant((c) =>
        noteRead(
          c,
          taken,
          {
            outcome,
            reason: err instanceof ReaderFailed && outcome === "unreadable" ? err.message : null,
            usage: err instanceof ReaderFailed ? err.usage : null,
            ms: Date.now() - started,
          },
          deps.now(),
        ),
      );
      throw err;
    }
    // The screen went while it was read (the test run's cleanup, say): the read is counted.
    if (read === undefined) throw notFound("score screen");
    return { screen: screenView(read) };
  });

  // A player's draft: added to the merge (it counts from now on) or dismissed.
  app.post<P>("/api/tournament/score-screens/:screen/decide", async (request) => {
    checkWritable(request);
    await crew(deps, request, [CREW]);
    const decision = oneOf(body(request), "decision", ["saved", "discarded"]);
    const tenant = tenantOf(request).tenant_id;
    return deps.db.tenant(async (c) => {
      const s = await screenOf(c, request.params.screen);
      if (s.state !== "draft") throw conflict("screen_decided", "This screen is already decided.");
      const ctx = await matchCtx(deps, c, tenant, s.session_id, s.match_id, true);
      await refuseScored(c, ctx);
      crewOk(
        await deps.matches.asCrew(
          asPerson(request),
          "POST",
          `${ctx.run.id}/matches/${ctx.m.id}/screenshots/${s.screenshot_id ?? ""}/decide`,
          { decision },
          keyFor(request, "decide"),
        ),
      );
      const { rows } = await c.query(
        `UPDATE tournament_screens SET state = $2 WHERE id = $1 RETURNING *`,
        [s.id, decision],
      );
      return { screen: screenView(rows[0] as unknown as ScreenRow) };
    });
  });
}
