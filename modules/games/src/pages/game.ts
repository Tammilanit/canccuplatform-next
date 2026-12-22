/**
 * A game's dialogs from its menu (#1266): Links and notes (the plan's dialog: the store link,
 * marked automatic while it comes from Discord's list; the wiki line; the Markdown note), Change
 * art, and Merge (the pack's sheet 06). Each is a page of its own, so it works without a script.
 */
import multipart from "@fastify/multipart";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError } from "@lanstage/kit";
import { html, notice } from "@lanstage/ui";
import { oneGame } from "../catalogue.js";
import { notFound } from "../errors.js";
import type { AppDeps } from "../http.js";
import type { Game } from "../model.js";
import { found, played } from "./crew-data.js";
import { artDialog, linksDialog, mergeDialog } from "./game-views.js";
import { back, formText, gamesPage, missingRight, must, pageCtx, viaApi } from "./crew-kit.js";
import type { ApiAnswer, PageCtx } from "./crew-kit.js";

type IdParams = { Params: { game_id: string } };
const GAME_ID = /^g_[0-9]{17,20}$/;
/** A game that is gone (merged, or never there) as null; any other failure stays one. */
const unlessGone = (err: unknown): null => {
  if (err instanceof KitError && err.status === 404) return null;
  throw err;
};
const hasError = (request: FastifyRequest) =>
  typeof (request.query as { error?: unknown }).error === "string";
/** The API's own limit on a cover (contracts/games.md, Moderation): 2 MB. */
const MAX_UPLOAD = 2 * 1024 * 1024;
const UPLOAD_REFUSALS: Partial<Record<string, string>> = {
  FST_REQ_FILE_TOO_LARGE: "A picture is at most 2 MB.",
  FST_INVALID_MULTIPART_CONTENT_TYPE: "Pick a picture file to upload.",
};

/** A game of the event or of Discord's list; a merged one is final, so its dialogs are gone. */
export async function gameOf(deps: AppDeps, id: string): Promise<Game> {
  const g = GAME_ID.test(id) ? await deps.db.tenant((c) => oneGame(c, id)) : null;
  if (g === null || g.status === "merged") throw notFound("game");
  return g;
}

/** The store an address belongs to, as an organiser's own link names it (games.openapi.yaml). */
export function storeOf(url: string): string {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "other";
  }
  const is = (...names: string[]) => names.some((n) => host === n || host.endsWith(`.${n}`));
  if (is("steampowered.com", "steamcommunity.com")) return "steam";
  if (is("xbox.com", "microsoft.com")) return "xbox";
  if (host === "play.google.com") return "google_play";
  if (is("epicgames.com")) return "epic";
  if (is("gog.com")) return "gog";
  if (is("battle.net", "blizzard.com")) return "battle_net";
  if (is("ubisoft.com", "ubi.com")) return "ubisoft";
  return "other";
}

const path = (id: string, tail = "") => `crew/games/${encodeURIComponent(id)}${tail}`;
const api = (id: string, tail = "") => `/api/games/catalogue/${encodeURIComponent(id)}${tail}`;

function dialogPage(
  request: FastifyRequest,
  reply: Parameters<typeof gamesPage>[1],
  deps: AppDeps,
  c: PageCtx,
  title: string,
  description: string,
  body: Parameters<typeof gamesPage>[4]["body"],
) {
  return gamesPage(request, reply, deps, c, {
    title,
    description,
    crumb: { href: "/games/crew", label: "Games" },
    narrow: true,
    body,
  });
}

/**
 * The revision the person saw, from the dialog's form, so a change made after it opened answers
 * `version_conflict` instead of being overwritten; a form without one counts as read now.
 */
function seenRevision(request: FastifyRequest, g: Game): number {
  const n = Number(formText(request, "revision"));
  return formText(request, "revision") !== "" && Number.isInteger(n) ? n : g.revision;
}

/** What the Links and notes form changes, in order; each step runs only for what changed. */
function linkSteps(request: FastifyRequest, c: PageCtx, g: Game, note: string) {
  const body = (request.body ?? {}) as Record<string, unknown>;
  const revision = seenRevision(request, g);
  const steps: { method: "PATCH" | "PUT" | "DELETE"; url: string; json?: unknown }[] = [];
  if (c.can.moderate && "store_url" in body) {
    const url = formText(request, "store_url");
    const shown = g.store_links[0]?.url ?? "";
    if (url === "" && g.store_links_own)
      steps.push({ method: "PATCH", url: api(g.id), json: { revision, store_links: null } }); // prettier-ignore
    else if (url !== "" && url !== shown) {
      // The dialog shows only the first link: the crew's other own links (set through the API)
      // stay. The list's own links are replaced whole, as an own link always does.
      const rest = g.store_links_own ? g.store_links.slice(1) : [];
      steps.push({ method: "PATCH", url: api(g.id), json: { revision, store_links: [{ store: storeOf(url), url }, ...rest] } }); // prettier-ignore
    }
  }
  if (c.can.notes && "wiki" in body) {
    const choice = formText(request, "wiki");
    const own = formText(request, "wiki_url");
    if (choice === "pattern" && g.wiki_choice !== "pattern")
      steps.push({ method: "DELETE", url: api(g.id, "/wiki") });
    if (choice === "none" && g.wiki_choice !== "none")
      steps.push({ method: "PUT", url: api(g.id, "/wiki"), json: { none: true } });
    if (choice === "own" && (g.wiki_choice !== "own" || g.wiki?.url !== own))
      steps.push({ method: "PUT", url: api(g.id, "/wiki"), json: { url: own } });
  }
  if (c.can.notes && "note" in body) {
    const text = ((body.note as string | undefined) ?? "").replace(/\r\n/g, "\n").trim();
    if (text !== note) steps.push({ method: "PUT", url: api(g.id, "/note"), json: { note: text } });
  }
  return steps;
}

async function noteOf(app: FastifyInstance, request: FastifyRequest, c: PageCtx, id: string) {
  if (!c.can.notes) return "";
  const note = must(await viaApi(app, request, "GET", api(id, "/note"))).note;
  return typeof note === "string" ? note : "";
}

export function gamePages(app: FastifyInstance, deps: AppDeps): void {
  void app.register(multipart, { limits: { fileSize: MAX_UPLOAD, files: 1, fields: 4 } });

  app.get<IdParams>("/crew/games/:game_id", async (request, reply) => {
    const c = await pageCtx(deps, request);
    if (!c.can.notes && !c.can.moderate) throw missingRight();
    const g = await gameOf(deps, request.params.game_id);
    const note = await noteOf(app, request, c, g.id);
    return dialogPage(
      request,
      reply,
      deps,
      c,
      g.name,
      "Its store link, its wiki link and the crew's note.",
      linksDialog(g, note, c.can),
    );
  });

  app.post<IdParams>("/crew/games/:game_id", async (request, reply) => {
    const c = await pageCtx(deps, request);
    if (!c.can.notes && !c.can.moderate) throw missingRight();
    const g = await gameOf(deps, request.params.game_id);
    const note = await noteOf(app, request, c, g.id);
    for (const s of linkSteps(request, c, g, note)) {
      const a = await viaApi(app, request, s.method, s.url, s.json);
      // A refusal stops here: what was saved before it stays (each save is audited on its own).
      if (a.status >= 400) return back(reply, path(g.id), a);
    }
    return back(reply, "crew", undefined, `${g.name}: links and notes saved.`);
  });

  app.get<IdParams>("/crew/games/:game_id/art", async (request, reply) => {
    const c = await pageCtx(deps, request);
    if (!c.can.moderate) throw missingRight();
    const g = await gameOf(deps, request.params.game_id);
    return dialogPage(
      request,
      reply,
      deps,
      c,
      g.name,
      "Its large picture: heroes, cards and banners.",
      artDialog(g),
    );
  });

  app.post<IdParams>("/crew/games/:game_id/art", async (request, reply) => {
    const c = await pageCtx(deps, request);
    if (!c.can.moderate) throw missingRight();
    const g = await gameOf(deps, request.params.game_id);
    let a: ApiAnswer;
    try {
      const file = await request.file();
      const data = file === undefined ? Buffer.alloc(0) : await file.toBuffer();
      a = await viaApi(app, request, "PUT", api(g.id, "/cover"), data, file?.mimetype ?? "application/octet-stream"); // prettier-ignore
    } catch (err) {
      // @fastify/multipart's errors carry a code; their messages are not ours to show.
      const words = UPLOAD_REFUSALS[(err as { code?: unknown } | null)?.code as string];
      if (words === undefined) throw err;
      a = { status: 400, body: { error: { message: words } } };
    }
    // The API takes only pictures; anything else is its refusal in words, never a 415 page.
    if (a.status === 415)
      a = { status: 400, body: { error: { message: "Pick a PNG, JPEG or WebP picture." } } };
    if (a.status >= 400) return back(reply, path(g.id, "/art"), a);
    return back(reply, "crew", undefined, `${g.name}: art changed.`);
  });

  app.get<IdParams & { Querystring: { q?: string; into?: string } }>(
    "/crew/games/:game_id/merge",
    async (request, reply) => {
      const c = await pageCtx(deps, request);
      if (!c.can.moderate) throw missingRight();
      const g = await gameOf(deps, request.params.game_id);
      const q = (request.query.q ?? "").trim();
      // A target that can no longer take the merge (a refused POST comes back here with it) shows
      // the search again, with the refusal or these words as its notice, never an error page.
      const picked = request.query.into === undefined ? null : await gameOf(deps, request.query.into).catch(unlessGone); // prettier-ignore
      const into = picked !== null && picked.id !== g.id && picked.status === "active" ? picked : null; // prettier-ignore
      const gone =
        request.query.into !== undefined && into === null && !hasError(request)
          ? notice({ kind: "down", title: "That game can't take a merge", text: "A game merges into another active game: pick one." }) // prettier-ignore
          : "";
      const hits = (await found(deps, q, await played(deps, c.t.tenant_id))).filter((h) => h.game.id !== g.id); // prettier-ignore
      return dialogPage(
        request,
        reply,
        deps,
        c,
        g.name,
        "The same game as another: merge it there.",
        html`${gone}${mergeDialog(g, q, hits, into)}`,
      );
    },
  );

  app.post<IdParams>("/crew/games/:game_id/merge", async (request, reply) => {
    const c = await pageCtx(deps, request);
    if (!c.can.moderate) throw missingRight();
    const g = await gameOf(deps, request.params.game_id);
    const into = formText(request, "into");
    const a = await viaApi(app, request, "POST", api(g.id, "/merge"), { into, revision: seenRevision(request, g) }); // prettier-ignore
    if (a.status >= 400)
      return back(reply, path(g.id, `/merge?into=${encodeURIComponent(into)}`), a);
    return back(reply, "crew", undefined, `${g.name} is merged.`);
  });
}
