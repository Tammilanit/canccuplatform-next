/** The games API on an event's hostname (contracts/games.md, games.openapi.yaml). */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { catalogue, oneGame, PAGE, PAGE_MAX, search } from "./catalogue.js";
import { invalid, notFound } from "./errors.js";
import {
  IGNORE,
  MODERATE,
  caller,
  checkOn,
  checkWritable,
  crew,
  guestRead,
  holds,
  isMember,
} from "./http.js";
import type { AppDeps } from "./http.js";
import { change, edit, ignore, merge, setFeatured, unignore } from "./moderation.js";
import type { Edit } from "./moderation.js";
import { listIdOf } from "./model.js";
import type { Game } from "./model.js";
import { previewRoutes } from "./preview.js";
import { entry } from "./store.js";
import { STORES } from "./stores.js";
import type { StoreLink } from "./stores.js";
import { KitError } from "@lanstage/kit";

type Body = Record<string, unknown>;
type Q = Record<string, string | undefined>;
type IdParams = { Params: { game_id: string } };

const GAME_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SNOWFLAKE = /^[0-9]{17,20}$/;

function bodyOf(request: FastifyRequest): Body {
  const b = request.body;
  if (typeof b !== "object" || b === null || Array.isArray(b))
    throw invalid("body", "must be an object");
  return b as Body;
}

function gameId(raw: string): string {
  if (!GAME_ID.test(raw)) throw notFound("game");
  return raw;
}

function intOf(
  raw: string | undefined,
  field: string,
  min: number,
  max: number,
  fallback: number,
): number {
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw invalid(field, `must be ${min}–${max}`);
  return n;
}

const missingRight = (right: string): KitError =>
  new KitError(`This needs right ${right}.`, { status: 403, code: "missing_right" });

function strings(v: unknown, field: string, max: number, pattern?: RegExp, len = 120): string[] {
  if (!Array.isArray(v) || v.length > max) throw invalid(field, `must be a list of at most ${max}`);
  const out = v.map((x) => {
    if (typeof x !== "string" || x.trim() === "" || x.length > len || (pattern && !pattern.test(x)))
      throw invalid(field, "holds an invalid value");
    return x.trim();
  });
  if (new Set(out).size !== out.length) throw invalid(field, "repeats a value");
  return out;
}

/** An https address of at most 500 characters, or a 400 for `field`. */
export function httpsUrl(v: unknown, field: string, http = false): string {
  let url: URL | null;
  try {
    url = typeof v === "string" && v.length <= 500 ? new URL(v) : null;
  } catch {
    url = null;
  }
  const ok = url !== null && (url.protocol === "https:" || (http && url.protocol === "http:"));
  if (!ok || url === null || url.username !== "" || url.password !== "")
    throw invalid(field, http ? "must be an http or https address" : "must be an https address");
  return url.href;
}

function readStoreLinks(v: unknown): StoreLink[] | null {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length > 5)
    throw invalid("store_links", "must be a list of at most 5");
  return v.map((raw, i) => {
    const l = (raw ?? {}) as Body;
    if (typeof l.store !== "string" || !STORES.includes(l.store))
      throw invalid(`store_links[${i}].store`, `must be one of ${STORES.join(", ")}`);
    return { store: l.store, url: httpsUrl(l.url, `store_links[${i}].url`) };
  });
}

function readEdit(b: Body): Edit {
  if (typeof b.revision !== "number" || !Number.isInteger(b.revision) || b.revision < 1)
    throw invalid("revision", "is required");
  const out: Edit = { revision: b.revision };
  if (b.name !== undefined) {
    if (typeof b.name !== "string" || b.name.trim() === "" || b.name.trim().length > 80)
      throw invalid("name", "must be 1–80 characters");
    out.name = b.name.trim();
  }
  if (b.store_ids !== undefined) {
    if (typeof b.store_ids !== "object" || b.store_ids === null || Array.isArray(b.store_ids))
      throw invalid("store_ids", "must be an object");
    const ids: Record<string, string> = {};
    for (const [k, v] of Object.entries(b.store_ids as Body)) {
      if (!["steam", "epic", "gog", "battle_net", "riot"].includes(k)) continue;
      if (
        typeof v !== "string" ||
        v === "" ||
        v.length > 64 ||
        (k === "steam" && !/^[0-9]{1,10}$/.test(v))
      )
        throw invalid(`store_ids.${k}`, "is invalid");
      ids[k] = v;
    }
    out.store_ids = ids;
  }
  if (b.store_links !== undefined) out.store_links = readStoreLinks(b.store_links);
  if (b.discord !== undefined) {
    const d = b.discord as Body | null;
    if (typeof d !== "object" || d === null) throw invalid("discord", "must be an object");
    out.discord = {
      application_ids: strings(d.application_ids, "discord.application_ids", 20, SNOWFLAKE, 20),
      name_aliases: strings(d.name_aliases, "discord.name_aliases", 20),
    };
  }
  return out;
}

export { bodyOf, gameId };

/**
 * A game as its reader may see it: the wiki link only to a signed-in member of the event, like
 * the note (#1267; the Games track's plan). The cached catalogue is shared, so it is cut per read.
 */
export const asSeen = (game: Game, member: boolean): Game =>
  member ? game : { ...game, wiki: null };

export function routes(app: FastifyInstance, deps: AppDeps): void {
  previewRoutes(app, deps);
  app.get("/api/games/catalogue", async (request) => {
    const ctx = checkOn(request);
    const session = await caller(deps, request);
    guestRead(request, session);
    const query = request.query as Q;
    const includeHidden = query.include_hidden === "true";
    if (includeHidden && !holds(session, request, MODERATE) && !holds(session, request, IGNORE))
      throw missingRight(MODERATE);
    const q = query.q;
    const member = await isMember(deps, request, session);
    if (q !== undefined && q.length > 60) throw invalid("q", "must be at most 60 characters");
    const found =
      q === undefined
        ? await catalogue(deps, ctx.tenant_id, includeHidden)
        : await search(deps, q, {
            limit: intOf(query.limit, "limit", 1, PAGE_MAX, PAGE),
            offset: intOf(query.offset, "offset", 0, 100_000, 0),
            includeHidden,
          });
    return { ...found, games: found.games.map((g) => asSeen(g, member)) };
  });

  app.get<IdParams>("/api/games/catalogue/:game_id", async (request) => {
    checkOn(request);
    const session = await caller(deps, request);
    guestRead(request, session);
    const game = await deps.db.tenant((c) => oneGame(c, gameId(request.params.game_id)));
    const sees = holds(session, request, MODERATE) || holds(session, request, IGNORE);
    if (game === null || (game.status === "hidden" && !sees)) throw notFound("game");
    return asSeen(game, await isMember(deps, request, session));
  });

  app.put("/api/games/featured", async (request) => {
    const ctx = checkOn(request);
    checkWritable(request);
    const session = await crew(deps, request, MODERATE);
    const ids = strings(bodyOf(request).game_ids, "game_ids", 5000, GAME_ID, 64);
    await change(deps, ctx.tenant_id, session, (w) => setFeatured(w, ids));
    return catalogue(deps, ctx.tenant_id, false);
  });

  const ignoreRoute = async (request: FastifyRequest<IdParams>, on: boolean) => {
    const ctx = checkOn(request);
    checkWritable(request);
    const session = await crew(deps, request, IGNORE, MODERATE);
    const id = gameId(request.params.game_id);
    if (on && listIdOf(id) === null && !(await deps.db.tenant((c) => oneGame(c, id))))
      throw notFound("game");
    return change(deps, ctx.tenant_id, session, (w) => (on ? ignore(w, id) : unignore(w, id)));
  };
  app.put<IdParams>("/api/games/catalogue/:game_id/ignored", (r) => ignoreRoute(r, true));
  app.delete<IdParams>("/api/games/catalogue/:game_id/ignored", (r) => ignoreRoute(r, false));

  app.patch<IdParams>("/api/games/catalogue/:game_id", async (request) => {
    const ctx = checkOn(request);
    checkWritable(request);
    const b = bodyOf(request);
    const id = gameId(request.params.game_id);
    const { status, ...rest } = b;
    // Hiding is ignoring: the crew's ignore right is enough for a change of the status alone.
    const statusOnly = status !== undefined && Object.keys(rest).every((k) => k === "revision");
    const session = statusOnly
      ? await crew(deps, request, IGNORE, MODERATE)
      : await crew(deps, request, MODERATE);
    if (status !== undefined && status !== "active" && status !== "hidden")
      throw invalid("status", "must be active or hidden");
    const e = readEdit(b);
    return change(deps, ctx.tenant_id, session, async (w) => {
      // A status alone is the ignore or un-ignore, which a listed game not entered yet may take.
      const skipEdit = statusOnly && (await entry(w.c, id)) === null;
      let game = skipEdit ? null : await edit(w, id, e);
      if (status === "hidden") game = await ignore(w, id);
      if (status === "active") game = await unignore(w, id);
      return game as Game;
    });
  });

  app.post<IdParams>("/api/games/catalogue/:game_id/merge", async (request) => {
    const ctx = checkOn(request);
    checkWritable(request);
    const session = await crew(deps, request, MODERATE);
    const b = bodyOf(request);
    if (typeof b.into !== "string" || !GAME_ID.test(b.into)) throw invalid("into", "is required");
    if (typeof b.revision !== "number" || !Number.isInteger(b.revision))
      throw invalid("revision", "is required");
    const into = b.into;
    const revision = b.revision;
    const id = gameId(request.params.game_id);
    return change(deps, ctx.tenant_id, session, (w) => merge(w, id, into, revision));
  });
}
