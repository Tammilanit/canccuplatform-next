/**
 * The hub's dev-only sample shot (test harness H3, #1040): a drawn score screen of the signed-in
 * player's own match, registered for the dev reader, so the PO can send a readable shot from the
 * phone. It is registered by the copy the upload will store: the same file re-encodes the same.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { registerShot } from "../dev-reader.js";
import { notFound } from "../errors.js";
import { SIGN_IN, maybeSignedIn } from "../http.js";
import type { AppDeps } from "../http.js";
import { cleanPhoto } from "../photos.js";
import { drawScoreScreen, readingOf } from "../sim-shot.js";
import { mustSession } from "../store.js";
import type { Loaded } from "../store.js";
import type { RunMatch } from "../types.js";
import { PREFIX } from "./kit.js";

type P = { Params: { session: string } };

/** The player's match in play now: the last one called and not yet scored. */
export function playingMatch(l: Loaded, userId: string): RunMatch | undefined {
  return (l.s.run?.matches ?? [])
    .filter((m) => m.state !== "waiting" && m.state !== "scored")
    .filter((m) =>
      m.sides
        .flatMap((x) => x.entrant_ids)
        .some((e) => l.s.run?.entrants.find((x) => x.id === e)?.user_id === userId),
    )
    .at(-1);
}

export function sampleShotPages(app: FastifyInstance, deps: AppDeps): void {
  app.get<P>("/sessions/:session/sample-shot", async (request: FastifyRequest<P>, reply) => {
    if (deps.devReader === undefined) throw notFound("page");
    const me = await maybeSignedIn(deps, request);
    if (me === null) return reply.redirect(`${SIGN_IN}?next=${encodeURIComponent(PREFIX)}`, 303);
    const l = await deps.db.tenant((c) => mustSession(c, request.params.session));
    const m = playingMatch(l, me.userId);
    if (m === undefined) throw notFound("match of yours in play");
    const nameOf = (id: string) =>
      l.s.run?.entrants.find((e) => e.id === id)?.name ?? "Removed player";
    // Display names: each links to its player on the scoring sheet without the crew's help.
    const reading = readingOf(
      m.sides.map((s) => ({ name: s.name, players: s.entrant_ids.map(nameOf) })),
    );
    const image = await drawScoreScreen(l.s.game_name, reading);
    const stored = await cleanPhoto(image, "image/png");
    await deps.db.tenant((c) => registerShot(c, stored.image, l.s.id, reading));
    return reply
      .type("image/png")
      .header("content-disposition", `attachment; filename="score-screen-${l.s.id}.png"`)
      .header("cache-control", "private, no-store")
      .send(image);
  });
}
