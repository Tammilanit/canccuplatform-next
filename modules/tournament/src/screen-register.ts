/**
 * A score screen's registration with matches (#1276), after our row and file have committed
 * (`registering`, routes-screens.ts): matches takes the screenshot as the side it was sent from,
 * and the crew's is saved there; our row is then `saved` (the crew's) or `draft` (a player's).
 *
 * Each call to matches carries a key derived from the screen's id, not from the request, so taking
 * the step again replays what matches already did: never a second screenshot, never a decide on a
 * screenshot already saved (404). It runs once at once after the commit, again on each retry of
 * the upload, and on the uploader's next crew scoring page or hub (`retryOwnScreens`). It is sent
 * as the uploader, whose cookie only their own request carries, and whose key only theirs replays:
 * the upkeep cannot take it. The upkeep drops a screen still `registering` after its deadline only
 * while matches has no screenshot of it (file-drops.ts); once it has one, the screen and its file
 * stay, for matches may hold it saved. Nothing is undone in matches: a screenshot whose row later
 * goes is at most a draft that counts for nothing.
 */
import { createHash } from "node:crypto";
import { KitError, requireTenant } from "@lanstage/kit";
import type { AppDeps } from "./http.js";
import { dropLater } from "./file-drops.js";
import { restateUpload } from "./idempotency.js";
import { crewOk } from "./matches-client.js";
import type { AsPerson } from "./matches-client.js";
import { matchCtx } from "./scoring.js";
import type { ScreenRow } from "./scoring.js";
import type { SessionRow } from "./types.js";
import { sessionName } from "./views.js";

const stepKey = (screen: string, step: string): string =>
  createHash("sha256").update(`${screen}/${step}`).digest("base64url").slice(0, 43);

/** Matches' refusal by a rule of the match (scored, not a player, no such match): final. */
const refused = (err: unknown): err is KitError =>
  err instanceof KitError && (err.status === 404 || err.status === 409);

/** Matches replays a key for 24 hours; a retry after that would be a new step, not a replay. */
const RETRY_WINDOW_MS = 24 * 60 * 60_000;
/** A page load finishes a few screens at most; the next load takes the rest. */
const RETRY_LIMIT = 5;

/**
 * The state matches holds a screenshot in after it refused the decide (a draft the match no longer
 * takes, or one decided already), or null when matches cannot say.
 */
async function heldAs(deps: AppDeps, who: AsPerson, base: string, shot: string) {
  try {
    const listed = crewOk(await deps.matches.asCrew(who, "GET", base, undefined, undefined));
    const all = (listed.body.screenshots ?? []) as { id: string; state: string }[];
    const state = all.find((x) => x.id === shot)?.state;
    return state === "draft" || state === "saved" || state === "discarded" ? state : null;
  } catch {
    return null;
  }
}

/**
 * Takes the step for a `registering` screen, the same for each caller (the upload, its retry, the
 * uploader's page load). A refusal of the screenshot by a rule of the match drops the screen (its
 * file with the sweep) and becomes the upload's kept answer in the same transaction, so a retry
 * with its key answers the refusal whichever caller met it; it is returned for the uploader to
 * see. A refusal of the
 * decide settles the screen in the state matches holds its screenshot in, so it leaves the
 * retries. Anything else (matches unreachable, an answer lost) is logged and the screen stays
 * `registering` with its file: matches may have the screenshot and hold it saved.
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
  let shot = s.screenshot_id;
  try {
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
    if (refused(err) && shot === null) {
      await deps.db.tenant(async (c) => {
        const { rows } = await c.query(
          `DELETE FROM tournament_screens WHERE id = $1 AND state = 'registering' RETURNING file, bytes`,
          [s.id],
        );
        const gone = rows[0] as { file: string; bytes: number } | undefined;
        if (gone !== undefined) await dropLater(c, "screens", gone.file, gone.bytes, deps.now());
        // A sender the privacy delete removed has no kept answers left to restate.
        if (s.uploaded_by_user_id !== null) {
          const answer = { status: err.status, body: err.toBody() };
          await restateUpload(c, `user:${s.uploaded_by_user_id}`, s.id, answer);
        }
      });
      return err;
    }
    const state = refused(err) && shot !== null ? await heldAs(deps, who, base, shot) : null;
    if (state !== null) {
      await deps.db.tenant((c) =>
        c.query(
          `UPDATE tournament_screens SET state = $2 WHERE id = $1 AND state = 'registering'`,
          [s.id, state],
        ),
      );
      return null;
    }
    deps.log.warn(
      { err, screen: s.id },
      "registering a score screen with matches failed; its uploader's retry or next page tries again",
    );
    return null;
  }
}

/**
 * The viewer's own `registering` screens, taken again on their crew scoring page and hub: the
 * only requests that carry their cookie once the upload is answered. A failure is logged and
 * never fails the page.
 */
export async function retryOwnScreens(deps: AppDeps, who: AsPerson, userId: string): Promise<void> {
  const { rows } = await deps.db.tenant((c) =>
    c.query(
      `SELECT id FROM tournament_screens
       WHERE state = 'registering' AND uploaded_by_user_id = $1 AND created_at > $2
       ORDER BY created_at, id LIMIT $3`,
      [userId, new Date(deps.now().getTime() - RETRY_WINDOW_MS), RETRY_LIMIT],
    ),
  );
  for (const { id } of rows as { id: string }[]) {
    try {
      await registerScreen(deps, who, id);
    } catch (err) {
      deps.log.warn({ err, screen: id }, "retrying a score screen's registration failed");
    }
  }
}

/** A score screen the viewer sent that never reached matches: its session and when it was sent. */
export interface NotSent {
  session: string;
  sent_at: Date;
}

/** The viewer's not-told screens, and how the page that shows them marks them told. */
export interface NotSentRead {
  list: NotSent[];
  /** Marks them told; a page calls it once it is about to be returned, never for a HEAD. */
  told(): Promise<void>;
}

/**
 * The viewer's `failed` screens (file-drops.ts) not told yet: the page that shows them is the
 * uploader's next one, and the next after it says nothing. Marked told only once that page is
 * built (#1643): one that fails on a later read, or Fastify's HEAD for the GET, leaves them for the
 * next page. Two pages loading at once may both show them; better twice than never.
 */
export async function readNotSent(
  deps: AppDeps,
  userId: string,
  method: string,
): Promise<NotSentRead> {
  const { rows } = await deps.db.tenant((c) =>
    c.query(
      `SELECT r.id, s.game_name, s.label, r.created_at AS sent_at
       FROM tournament_screens r JOIN tournament_sessions s
         ON s.tenant_id = r.tenant_id AND s.id = r.session_id
       WHERE r.state = 'failed' AND r.told_at IS NULL AND r.uploaded_by_user_id = $1`,
      [userId],
    ),
  );
  const found = rows as unknown as (Pick<SessionRow, "game_name" | "label"> & {
    id: string;
    sent_at: Date;
  })[];
  const ids = found.map((r) => r.id);
  return {
    list: found
      .map((r) => ({ session: sessionName(r), sent_at: r.sent_at }))
      .sort((a, b) => +a.sent_at - +b.sent_at),
    told: async () => {
      if (ids.length === 0 || method === "HEAD") return;
      await deps.db.tenant((c) =>
        c.query(
          `UPDATE tournament_screens SET told_at = $2 WHERE id = ANY($1) AND told_at IS NULL`,
          [ids, deps.now()],
        ),
      );
    },
  };
}
