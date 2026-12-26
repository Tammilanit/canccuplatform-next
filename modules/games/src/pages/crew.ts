/**
 * The organiser's Games page (`/games/crew`, #1266, G6): Main games, Most played here, Ignored and
 * the Wiki, and their actions. Each action goes through the games API as the person, which checks
 * the right, writes the audit entry and sends the events.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { html, undoBar } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { oneGame } from "../catalogue.js";
import type { AppDeps } from "../http.js";
import type { Game } from "../model.js";
import { found, ignored, played } from "./crew-data.js";
import type { Played } from "./crew-data.js";
import { PREFIX, back, formText, gamesPage, missingRight, pageCtx, viaApi } from "./crew-kit.js";
import { ignoredCard, mainGamesCard, mostPlayedCard } from "./crew-views.js";
import { readWiki, wikiCard, wikiUnread } from "./wiki-panel.js";
import type { WikiOut } from "./wiki-panel.js";

type Q = { add_q?: string; ignore_q?: string; all?: string; advanced?: string; ignored?: string };
type IdParams = { Params: { game_id: string } };

/** The games the Wiki panel offers as its example's game, the current one first kept. */
async function exampleGames(deps: AppDeps, p: Played, w: WikiOut): Promise<Game[]> {
  const games = p.ranked.slice(0, 300).map((r) => r.game);
  const id = w.example_game_id;
  if (id === null || games.some((g) => g.id === id)) return games;
  const g = await deps.db.tenant((c) => oneGame(c, id));
  return g === null ? games : [g, ...games];
}

/** The new Main games list for a form's `op`, or null for one the list does not allow. */
export function reordered(list: string[], op: string, id: string, order: string): string[] | null {
  const at = list.indexOf(id);
  const swap = (i: number, j: number) => {
    const out = [...list];
    [out[i], out[j]] = [out[j] as string, out[i] as string];
    return out;
  };
  if (op === "add") return at >= 0 ? list : [...list, id];
  if (op === "remove") return list.filter((g) => g !== id);
  if (op === "up") return at > 0 ? swap(at, at - 1) : list;
  if (op === "down") return at >= 0 && at < list.length - 1 ? swap(at, at + 1) : list;
  if (op === "order") {
    const next = order.split(",").filter(Boolean);
    const same = next.length === list.length && [...next].sort().join() === [...list].sort().join();
    return same ? next : null;
  }
  return null;
}

/** Undo for the game just ignored (#1603): un-ignoring is its way back, as the list's button is. */
function undoIgnore(gone: { id: string; name: string }[], id: string | undefined): Html | string {
  const g = id === undefined ? undefined : gone.find((r) => r.id === id);
  if (g === undefined) return "";
  const url = `${PREFIX}crew/games/${encodeURIComponent(g.id)}/unignore`;
  return undoBar({ text: `${g.name} ignored`, url, strip: "ignored", reload: true });
}

export function crewPages(app: FastifyInstance, deps: AppDeps): void {
  app.get<{ Querystring: Q }>("/crew", async (request, reply) => {
    const c = await pageCtx(deps, request);
    const q = request.query;
    const addQ = c.can.moderate ? (q.add_q ?? "").trim() : "";
    const ignoreQ = c.can.ignore ? (q.ignore_q ?? "").trim() : "";
    const games = c.can.moderate || c.can.ignore || c.can.notes;
    const p = await played(deps, c.t.tenant_id);
    const [addHits, ignoreHits, gone, wiki] = await Promise.all([
      found(deps, addQ, p),
      found(deps, ignoreQ, p),
      c.can.ignore ? ignored(deps) : Promise.resolve([]),
      c.can.settingsRead ? readWiki(app, request) : Promise.resolve(null),
    ]);
    // The plan's two columns: Main games, and Most played here over Ignored, so neither leaves
    // a gap beside it. The band puts the second column under the first on a phone.
    const column = [
      games
        ? mostPlayedCard(p, c.can, q.all === "1", c.session.rights.has("bot.connection.read"))
        : "",
      c.can.ignore ? ignoredCard(gone, c.t.time_zone, ignoreQ, ignoreHits) : "",
    ];
    const panels = [
      c.can.moderate ? mainGamesCard(p, addQ, addHits) : "",
      html`<div class="gms-column">${column}</div>`,
    ];
    const wikiPanel =
      wiki === null
        ? ""
        : wiki === "unread"
          ? wikiUnread()
          : wikiCard(
              wiki,
              await exampleGames(deps, p, wiki),
              c.can.settingsWrite,
              q.advanced === "1",
            );
    return gamesPage(request, reply, deps, c, {
      title: "Games",
      description: "What people play on the event's Discord. Only games Discord knows are counted.",
      tab: "games",
      body: html`<div class="lanstage-band gms-band">${panels}</div>
        ${wikiPanel}${undoIgnore(gone, q.ignored)}`,
    });
  });

  app.post("/crew/featured", async (request, reply) => {
    const c = await pageCtx(deps, request);
    if (!c.can.moderate) throw missingRight();
    const cat = await viaApi(app, request, "GET", "/api/games/catalogue");
    // The new list is built from this read: an empty one would clear or replace the whole order.
    if (cat.status >= 400) return back(reply, "crew", cat);
    const list = (cat.body.featured as string[] | undefined) ?? [];
    const next = reordered(list, formText(request, "op"), formText(request, "game_id"), formText(request, "order")); // prettier-ignore
    if (next === null)
      return back(reply, "crew", { status: 409, body: { error: { message: "Main games changed meanwhile: try again." } } }); // prettier-ignore
    const a = await viaApi(app, request, "PUT", "/api/games/featured", { game_ids: next });
    return back(reply, "crew", a);
  });

  const ignoreAction = (on: boolean) => async (request: FastifyRequest<IdParams>, reply: Parameters<typeof back>[0]) => {
    const c = await pageCtx(deps, request);
    if (!c.can.ignore) throw missingRight();
    const url = `/api/games/catalogue/${encodeURIComponent(request.params.game_id)}/ignored`;
    const a = await viaApi(app, request, on ? "PUT" : "DELETE", url);
    // An ignore acts at once; the page it lands on offers Undo, which un-ignores (#1603).
    const path = on ? `crew?ignored=${encodeURIComponent(request.params.game_id)}` : "crew";
    return back(reply, path, a, on ? undefined : "Back on the list.");
  }; // prettier-ignore
  app.post<IdParams>("/crew/games/:game_id/ignore", ignoreAction(true));
  app.post<IdParams>("/crew/games/:game_id/unignore", ignoreAction(false));
}
