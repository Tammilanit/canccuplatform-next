/**
 * Each game's note, wiki choice and art upload, and the event's wiki setting (contracts/games.md,
 * Art, Links and notes, The wiki link). A note is read only by a signed-in member of the event
 * through its own route: it is in no `Game` and no event, which say at most `has_note`.
 */
import type { FastifyInstance } from "fastify";
import { KitError, isLanAddress, releaseHeld } from "@lanstage/kit";
import type { Session, SqlClient } from "@lanstage/kit";
import { COVER_EDGE, finishCopy, reserveCopy } from "./art.js";
import { conflict, invalid, notFound } from "./errors.js";
import {
  MODERATE,
  NOTES,
  OWN_SETTINGS_READ,
  SETTINGS_READ,
  SETTINGS_WRITE,
  checkOn,
  checkWritable,
  crew,
  holds,
  IGNORE,
  member,
} from "./http.js";
import type { AppDeps } from "./http.js";
import { change, emitChanged, entered, reread } from "./moderation.js";
import type { Change } from "./moderation.js";
import { gameView } from "./model.js";
import type { Game } from "./model.js";
import { oneGame } from "./catalogue.js";
import { bodyOf, gameId, httpsUrl } from "./routes.js";
import { PLACEHOLDER, derivePattern, wikiHost } from "./wiki.js";

type IdParams = { Params: { game_id: string } };
const MAX_NOTE = 4000;
/** The upload's own limit (contracts/games.md, Moderation): PNG, JPEG or WebP, at most 2 MB. */
const MAX_UPLOAD = 2 * 1024 * 1024;

/** One change of a game (an entry, entering a listed game); a merged game is final. */
async function onGame(
  w: Change,
  id: string,
  fn: (before: Game) => Promise<{ changed: string; old: unknown; new: unknown } | null>,
): Promise<Game> {
  const e = await entered(w, id);
  if (e.status === "merged") throw conflict("game_merged", "A merged game cannot be changed.");
  const done = await fn(gameView(e));
  if (done === null) return gameView(e);
  await w.c.query(`UPDATE games_entries SET revision = revision + 1 WHERE id = $1`, [id]);
  const action = done.changed === "note" ? "games.note.saved" : "games.game.changed";
  await w.audit(action, id, { [done.changed]: { old: done.old, new: done.new } });
  const game = gameView(await reread(w.c, id));
  await emitChanged(w, game, [done.changed === "note" ? "note" : done.changed]);
  return game;
}

interface WikiRow {
  wiki_main: string | null;
  wiki_example: string | null;
  wiki_example_game: string | null;
  wiki_pattern: string | null;
  wiki_pattern_typed: boolean;
  wiki_lan: boolean;
  wiki_revision: number;
  wiki_checked_at: Date | null;
}

const EMPTY: WikiRow = {
  wiki_main: null,
  wiki_example: null,
  wiki_example_game: null,
  wiki_pattern: null,
  wiki_pattern_typed: false,
  wiki_lan: false,
  wiki_revision: 0,
  wiki_checked_at: null,
};

function wikiOut(r: WikiRow, approvedHost: string | null | undefined) {
  const host = wikiHost({ main: r.wiki_main, pattern: r.wiki_pattern });
  return {
    main_url: r.wiki_main,
    example_url: r.wiki_example,
    example_game_id: r.wiki_example_game,
    pattern: r.wiki_pattern,
    pattern_typed: r.wiki_pattern_typed,
    lan: r.wiki_lan,
    lan_approved: r.wiki_lan && host !== null && host === approvedHost,
    checked_at: r.wiki_checked_at?.toISOString() ?? null,
    revision: r.wiki_revision,
  };
}

const optionalUrl = (v: unknown, field: string): string | null =>
  v === undefined || v === null ? null : httpsUrl(v, field, true);

export function linkRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get<IdParams>("/api/games/catalogue/:game_id/note", async (request) => {
    checkOn(request);
    const session = await member(deps, request);
    const id = gameId(request.params.game_id);
    const found = await deps.db.tenant(async (c) => {
      const game = await oneGame(c, id);
      const { rows } = await c.query(
        `SELECT note, note_updated_at FROM games_entries WHERE id = $1`,
        [id],
      );
      return { game, row: rows[0] as { note: string; note_updated_at: Date | null } | undefined };
    });
    const sees = holds(session, request, MODERATE) || holds(session, request, IGNORE);
    if (found.game === null || (found.game.status === "hidden" && !sees)) throw notFound("game");
    return {
      game_id: id,
      note: found.row?.note ?? "",
      updated_at: found.row?.note_updated_at?.toISOString() ?? null,
    };
  });

  app.put<IdParams>("/api/games/catalogue/:game_id/note", async (request) => {
    const ctx = checkOn(request);
    checkWritable(request);
    const session = await crew(deps, request, NOTES);
    const note = bodyOf(request).note;
    if (typeof note !== "string" || note.length > MAX_NOTE)
      throw invalid("note", `must be text of at most ${MAX_NOTE} characters`);
    const id = gameId(request.params.game_id);
    return change(deps, ctx.tenant_id, session, (w) =>
      onGame(w, id, async () => {
        const { rows } = await w.c.query(`SELECT note FROM games_entries WHERE id = $1`, [id]);
        const old = (rows[0] as { note: string }).note;
        if (old === note) return null;
        await w.c.query(`UPDATE games_entries SET note = $2, note_updated_at = $3 WHERE id = $1`, [
          id,
          note,
          w.now,
        ]);
        // The audit log says who saved and how long the note is, never the text: notes hold
        // server passwords, and the log is read by more people than the members.
        return { changed: "note", old: old.length, new: note.length };
      }),
    );
  });

  const wikiChoice = async (
    id: string,
    session: Session,
    tenant: string,
    url: string | null,
    none: boolean,
  ) =>
    change(deps, tenant, session, (w) =>
      onGame(w, id, async (before) => {
        const next = url !== null ? "own" : none ? "none" : "pattern";
        const old = before.wiki_choice === "own" ? before.wiki?.url : before.wiki_choice;
        if (before.wiki_choice === next && (next !== "own" || before.wiki?.url === url))
          return null;
        await w.c.query(`UPDATE games_entries SET wiki_url = $2, wiki_none = $3 WHERE id = $1`, [
          id,
          url,
          none,
        ]);
        return { changed: "wiki", old, new: url ?? next };
      }),
    );

  app.put<IdParams>("/api/games/catalogue/:game_id/wiki", async (request) => {
    const ctx = checkOn(request);
    checkWritable(request);
    const session = await crew(deps, request, NOTES);
    const b = bodyOf(request);
    const id = gameId(request.params.game_id);
    if (b.none === true) return wikiChoice(id, session, ctx.tenant_id, null, true);
    return wikiChoice(id, session, ctx.tenant_id, httpsUrl(b.url, "url", true), false);
  });

  app.delete<IdParams>("/api/games/catalogue/:game_id/wiki", async (request) => {
    const ctx = checkOn(request);
    checkWritable(request);
    const session = await crew(deps, request, NOTES);
    return wikiChoice(gameId(request.params.game_id), session, ctx.tenant_id, null, false);
  });

  app.get("/api/games/wiki", async (request) => {
    const ctx = checkOn(request);
    await crew(deps, request, SETTINGS_READ, OWN_SETTINGS_READ, SETTINGS_WRITE);
    const row = await deps.db.tenant((c) => readWiki(c));
    return wikiOut(row, ctx.wiki_lan_hostname);
  });

  app.put("/api/games/wiki", async (request) => {
    const ctx = checkOn(request);
    checkWritable(request);
    const session = await crew(deps, request, SETTINGS_WRITE);
    const b = bodyOf(request);
    if (typeof b.revision !== "number" || !Number.isInteger(b.revision))
      throw invalid("revision", "is required");
    const revision = b.revision;
    const main = optionalUrl(b.main_url, "main_url");
    const example = optionalUrl(b.example_url, "example_url");
    const exampleGame = typeof b.example_game_id === "string" ? gameId(b.example_game_id) : null;
    if ((example === null) !== (exampleGame === null))
      throw invalid("example_game_id", "goes with example_url");
    let pattern: string | null = null;
    const typed = b.pattern !== undefined && b.pattern !== null;
    if (typed) {
      const p = typeof b.pattern === "string" ? b.pattern : "";
      if (p.split(PLACEHOLDER).length !== 2)
        throw invalid("pattern", `must hold ${PLACEHOLDER} once`);
      httpsUrl(p.replace(PLACEHOLDER, "x"), "pattern", true);
      pattern = p;
    } else if (example !== null && exampleGame !== null) {
      const game = await deps.db.tenant((c) => oneGame(c, exampleGame));
      if (game === null) throw notFound("game");
      pattern = derivePattern(example, game.name);
      if (pattern === null) {
        throw new KitError("The example page does not hold the game's name: type the pattern.", {
          status: 422,
          code: "pattern_not_found",
        });
      }
    }
    const host = wikiHost({ main, pattern });
    const lan = host !== null && (await deps.outbound.resolve(host)).some(isLanAddress);
    const out = await change(deps, ctx.tenant_id, session, async (w) => {
      const before = await readWiki(w.c, true);
      if (before.wiki_revision !== revision)
        throw conflict("version_conflict", "The wiki setting changed meanwhile.");
      const { rows } = await w.c.query(
        `INSERT INTO games_event (wiki_main, wiki_example, wiki_example_game, wiki_pattern,
           wiki_pattern_typed, wiki_lan, wiki_revision) VALUES ($1, $2, $3, $4, $5, $6, 1)
         ON CONFLICT (tenant_id) DO UPDATE SET wiki_main = $1, wiki_example = $2,
           wiki_example_game = $3, wiki_pattern = $4, wiki_pattern_typed = $5, wiki_lan = $6,
           wiki_revision = games_event.wiki_revision + 1
         RETURNING wiki_main, wiki_example, wiki_example_game, wiki_pattern, wiki_pattern_typed,
           wiki_lan, wiki_revision, wiki_checked_at`,
        [main, example, exampleGame, pattern, typed, lan],
      );
      await w.version();
      await w.audit("games.wiki.changed", "wiki", {
        main_url: { old: before.wiki_main, new: main },
        pattern: { old: before.wiki_pattern, new: pattern },
      });
      return rows[0] as unknown as WikiRow;
    });
    return wikiOut(out, ctx.wiki_lan_hostname);
  });

  app.addContentTypeParser(
    ["image/png", "image/jpeg", "image/webp"],
    { parseAs: "buffer", bodyLimit: MAX_UPLOAD },
    (_request, body, done) => {
      done(null, body);
    },
  );

  app.put<IdParams>("/api/games/catalogue/:game_id/cover", async (request) => {
    const ctx = checkOn(request);
    checkWritable(request);
    const session = await crew(deps, request, MODERATE);
    if (!Buffer.isBuffer(request.body))
      throw invalid("body", "must be a PNG, JPEG or WebP picture");
    const pic = await deps.art.pictures.clean(request.body, COVER_EDGE);
    if (pic === null) throw invalid("body", "must be a PNG, JPEG or WebP picture");
    const id = gameId(request.params.game_id);
    // Step one commits the copy's row and the audit entry; the file and the event follow.
    let reserved = 0;
    const file = await change(deps, ctx.tenant_id, session, async (w) => {
      const e = await entered(w, id);
      if (e.status === "merged") throw conflict("game_merged", "A merged game cannot be changed.");
      const made = await reserveCopy(deps, w.c, id, "cover", pic, true, w.now);
      reserved = pic.data.length;
      await w.audit("games.game.changed", id, {
        cover_url: { old: gameView(e).cover_url, new: "uploaded" },
      });
      return made;
    }).catch(async (err: unknown) => {
      // The row rolled back with the audit or the commit; tenants still holds its bytes.
      await releaseHeld(deps.files.storage, reserved, deps.log);
      throw err;
    });
    await finishCopy(deps, file, pic.data);
    return change(deps, ctx.tenant_id, session, async (w) => {
      await w.c.query(
        // art_wanted stays: the sweep may still owe the icon, and it never replaces this cover.
        `UPDATE games_entries SET revision = revision + 1 WHERE id = $1`,
        [id],
      );
      const game = gameView(await reread(w.c, id));
      await emitChanged(w, game, ["cover_url"]);
      return game;
    });
  });
}

async function readWiki(c: SqlClient, lock = false): Promise<WikiRow> {
  const { rows } = await c.query(
    `SELECT wiki_main, wiki_example, wiki_example_game, wiki_pattern, wiki_pattern_typed, wiki_lan,
       wiki_revision, wiki_checked_at FROM games_event${lock ? " FOR UPDATE" : ""}`,
    [],
  );
  return (rows[0] as WikiRow | undefined) ?? EMPTY;
}
