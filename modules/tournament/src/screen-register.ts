/**
 * A score screen's registration with matches (#1276), after our row and file have committed
 * (`registering`, routes-screens.ts): matches takes the screenshot as the side it was sent from,
 * and the crew's is saved there; our row is then `saved` (the crew's) or `draft` (a player's).
 *
 * Each call to matches carries a key derived from the screen's id, not from the request, so taking
 * the step again replays what matches already did: never a second screenshot, never a decide on a
 * screenshot already saved (404). It runs once at once after the commit and again on each retry
 * of the upload. It is sent as the uploader, whose cookie only their own request carries: the
 * upkeep cannot take it, and drops a screen still `registering` after its deadline instead
 * (file-drops.ts). Nothing is undone in matches: a screenshot whose row later goes is at most a
 * draft that counts for nothing.
 */
import { createHash } from "node:crypto";
import { KitError, requireTenant } from "@canccu/kit";
import type { AppDeps } from "./http.js";
import { dropLater } from "./file-drops.js";
import { crewOk } from "./matches-client.js";
import type { AsPerson } from "./matches-client.js";
import { matchCtx } from "./scoring.js";
import type { ScreenRow } from "./scoring.js";

const stepKey = (screen: string, step: string): string =>
  createHash("sha256").update(`screen:${screen}:${step}`).digest("base64url").slice(0, 43);

/** Matches' refusal by a rule of the match (scored, not a player, no such match): final. */
const refused = (err: unknown): err is KitError =>
  err instanceof KitError && (err.status === 404 || err.status === 409);

/**
 * Takes the step for a `registering` screen. A refusal by a rule of the match drops the screen
 * (its file with the sweep) and is returned for the uploader to see; anything else (matches
 * unreachable, an answer lost) is logged and the screen stays `registering` for the next try.
 */
export async function registerScreen(
  deps: AppDeps,
  who: AsPerson,
  id: string,
): Promise<KitError | null> {
  const found = await deps.db.tenant(async (c) => {
    const { rows } = await c.query(`SELECT * FROM tournament_screens WHERE id = $1`, [id]);
    const s = rows[0] as unknown as ScreenRow | undefined;
    if (s === undefined || s.state !== "registering") return null;
    // Matches' own run and match ids, as the scoring page's are not.
    const ctx = await matchCtx(deps, c, requireTenant(), s.session_id, s.match_id);
    return { s, base: `${ctx.run.id}/matches/${ctx.m.id}/screenshots` };
  });
  if (found === null) return null;
  const { s, base } = found;
  try {
    let shot = s.screenshot_id;
    if (shot === null) {
      const made = crewOk(
        await deps.matches.asCrew(
          who,
          "POST",
          `${base}?as=${s.source}`,
          { file: `tournament/screens/${s.id}`, draft: {} },
          stepKey(s.id, "register"),
        ),
      );
      shot = String(made.body.screenshot_id);
      // Kept at once: a later failure must not lose which screenshot matches made.
      await deps.db.tenant((c) =>
        c.query(`UPDATE tournament_screens SET screenshot_id = $2 WHERE id = $1`, [s.id, shot]),
      );
    }
    // Sent as the crew it counts at once; as a player it waits in the game master's queue.
    if (s.source === "crew")
      crewOk(
        await deps.matches.asCrew(
          who,
          "POST",
          `${base}/${shot}/decide`,
          { decision: "saved" },
          stepKey(s.id, "saved"),
        ),
      );
    await deps.db.tenant((c) =>
      c.query(`UPDATE tournament_screens SET state = $2 WHERE id = $1 AND state = 'registering'`, [
        s.id,
        s.source === "crew" ? "saved" : "draft",
      ]),
    );
    return null;
  } catch (err) {
    if (refused(err)) {
      await deps.db.tenant(async (c) => {
        const { rows } = await c.query(
          `DELETE FROM tournament_screens WHERE id = $1 AND state = 'registering' RETURNING file, bytes`,
          [s.id],
        );
        const gone = rows[0] as { file: string; bytes: number } | undefined;
        if (gone !== undefined) await dropLater(c, "screens", gone.file, gone.bytes, deps.now());
      });
      return err;
    }
    deps.log.warn(
      { err, screen: s.id },
      "registering a score screen with matches failed; a retry of its upload tries again",
    );
    return null;
  }
}
