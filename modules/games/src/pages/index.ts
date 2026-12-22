/**
 * The hub's Games pages (#1267, G5), under `/games/` on the event's hostname: the list with the
 * search, the hot card, Following, Main games and Most played here; one page per game, which the
 * `game` topic's push opens (contracts/games.md, The game topic); and the follow star's posts,
 * sent on to Notify as the person. Readable as the event's info-page mode lets in, like the API.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { KitError } from "@lanstage/kit";
import { html, icon } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { oneGame, search } from "../catalogue.js";
import { caller, checkOn, guestRead, isMember } from "../http.js";
import type { AppDeps } from "../http.js";
import type { Game } from "../model.js";
import { askerOf, counts, lists, row, today } from "./data.js";
import type { Counts } from "./data.js";
import { gamePage } from "./game-view.js";
import type { Note } from "./game-view.js";
import { crewRoutes } from "./crew-routes.js";
import { PREFIX, hubPage, pageError, signInTo, state, staticFile } from "./kit.js";
import {
  followedNote,
  hearingNotSaved,
  hotCard,
  notSavedNote,
  listOf,
  rowView,
  searchForm,
  section,
  signInCard,
} from "./views.js";

type Q = { Querystring: Record<string, string | undefined> };
type P = { Params: { game: string } } & Q;

/**
 * The star's redirect after Notify refused or did not answer: which way it failed (true: a follow),
 * or null. A `followed` id alone never says a follow was saved; the page checks the person's follows.
 */
const notSaved = (query: Q["Querystring"], id: string): boolean | null =>
  query.notfollowed === id ? true : query.notunfollowed === id ? false : null;

const GAME_ID = /^g_[0-9]{17,20}$/;
const SEARCH_PAGE = 20;
/** The cards at a game's foot (sheet 03 draws five). */
const MORE_GAMES = 5;

/** Whether the person follows the game; null for a guest or while Notify does not answer. */
const followed = (follows: Set<string> | null, id: string): boolean | null =>
  follows === null ? null : follows.has(id);

/** The person's follows: null for a guest, or while Notify does not answer. */
const followsOf = (deps: AppDeps, request: FastifyRequest, signedIn: boolean) =>
  signedIn ? deps.person.follows(askerOf(request.headers)) : Promise.resolve(null);

/** A game the event's lists may show: listed and not ignored, or merged (it opens its target). */
async function listed(deps: AppDeps, id: string): Promise<Game | null> {
  if (!GAME_ID.test(id)) return null;
  const g = await deps.db.tenant((c) => oneGame(c, id));
  return g === null || g.status === "hidden" ? null : g;
}

/**
 * The game a merged one ended in, through every merge since (A into B, then B into C); null when
 * that game is not listed. The seen set only guards a broken row: merges go into active games.
 */
async function mergedEnd(deps: AppDeps, id: string): Promise<Game | null> {
  const seen = new Set<string>();
  let g = await listed(deps, id);
  while (g !== null && g.status === "merged" && g.merged_into !== undefined && !seen.has(g.id)) {
    seen.add(g.id);
    g = await listed(deps, g.merged_into);
  }
  return g === null || g.status === "merged" ? null : g;
}

async function following(deps: AppDeps, c: Counts, follows: Set<string> | null): Promise<Html[]> {
  const out: Html[] = [];
  for (const id of follows ?? []) {
    const known = c.games.get(id) ?? (await listed(deps, id));
    if (known === null || known.status !== "active") continue;
    out.push(rowView(row(c, known), follows));
  }
  return out;
}

export function pageRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.setErrorHandler((err, request, reply) => pageError(err, request, reply, deps));

  app.get<{ Params: { name: string } }>("/static/:name", (request, reply) =>
    staticFile(request.params.name, reply),
  );
  // The organiser's Games page (#1266), /crew and below, with its own refusals and forms.
  crewRoutes(app, deps);

  app.get<Q>("/", async (request, reply) => {
    const ctx = checkOn(request);
    const shot = deps.shotStates === true ? request.query.state : undefined;
    if (shot === "down") throw new Error("Games down, drawn for the CI stack's shot");
    if (shot === "refused")
      throw new KitError("Refused, drawn for the CI stack's shot", { status: 403, code: "origin_refused" }); // prettier-ignore
    const session = await caller(deps, request);
    guestRead(request, session);
    const signedIn = session !== null;
    const q = (request.query.q ?? "").trim().slice(0, 60);
    const [c, follows] = await Promise.all([
      counts(deps, ctx.tenant_id),
      followsOf(deps, request, signedIn),
    ]);
    const { featured, most } = lists(c);
    const back = q === "" ? "" : `?q=${encodeURIComponent(q)}`;
    let found: Html = html``;
    if (q !== "") {
      const page = await search(deps, q, { limit: SEARCH_PAGE, offset: 0, includeHidden: false });
      found = section(
        "search",
        "Games on Discord",
        page.games.length === 0
          ? html`<p class="games-empty">No game on Discord's list is called that.</p>`
          : listOf(page.games.map((g) => rowView(row(c, g), follows, back))),
        "Following a game is just for you; it does not add it to the event's lists.",
      );
    }
    const done = request.query.followed ?? request.query.notfollowed ?? request.query.notunfollowed;
    const doneGame = done === undefined ? null : await listed(deps, done);
    const failed = doneGame === null ? null : notSaved(request.query, doneGame.id);
    const event = await deps.tenants.event(request.headers.host).catch(() => null);
    const mine = await following(deps, c, follows);
    const empty = featured.length === 0 && most.length === 0;
    let doneNote: Html | "" = "";
    if (doneGame !== null && failed !== null) doneNote = notSavedNote(doneGame.name, failed);
    else if (doneGame !== null && follows?.has(doneGame.id) === true) {
      doneNote = followedNote(
        doneGame,
        c.games.has(doneGame.id),
        event?.name ?? "the event",
        shot === "unread" ? null : await deps.person.hearing(askerOf(request.headers)),
      );
    }
    const body = html`${searchForm(q)}${found}${doneNote}
      ${request.query.hearing === "failed" ? hearingNotSaved() : ""}
      <div class="games-top">
        ${c.hotRow === null ? "" : hotCard(c.hotRow, followed(follows, c.hotRow.game.id))}
        ${
          signedIn
            ? mine.length === 0
              ? ""
              : section(
                  "following",
                  "Following",
                  listOf(mine),
                  "We'll tell you when a game you follow gets hot here.",
                )
            : signInCard()
        }
      </div>
      ${
        empty
          ? state({
              mark: icon("users"),
              kind: "quiet",
              title: "Nobody is playing yet",
              text: "The list fills by itself as people play on the event's Discord.",
            })
          : html`<div class="games-columns">
              ${
                featured.length === 0
                  ? ""
                  : section(
                      "main-games",
                      "Main games",
                      listOf(featured.map((r) => rowView(r, follows))),
                    )
              }
              ${
                most.length === 0
                  ? ""
                  : section(
                      "most-played",
                      "Most played here",
                      listOf(most.map((r) => rowView(r, follows))),
                    )
              }
            </div>`
      }`;
    return hubPage(request, reply, deps, {
      title: "Games",
      lead: html`What people play at ${event?.name ?? "the event"}, and the games you follow.`,
      signedIn,
      body,
    });
  });

  app.get<P>("/:game", async (request, reply) => {
    const ctx = checkOn(request);
    const session = await caller(deps, request);
    guestRead(request, session);
    const signedIn = session !== null;
    const g = await listed(deps, request.params.game);
    if (g === null) return notListed(request, reply, signedIn);
    if (g.status === "merged" && g.merged_into !== undefined)
      return reply.redirect(`${PREFIX}${g.merged_into}?moved=1`, 303);
    const member = await isMember(deps, request, session);
    const asker = askerOf(request.headers);
    const [c, follows, players, note, day] = await Promise.all([
      counts(deps, ctx.tenant_id),
      followsOf(deps, request, signedIn),
      member ? deps.person.players(asker, g.id) : Promise.resolve(null),
      member ? readNote(app, request, g.id) : Promise.resolve(null),
      today(deps, g.id),
    ]);
    // The foot's other games: the most played here, counts only.
    const more = [...c.games.values()]
      .filter((x) => x.id !== g.id)
      .map((x) => row(c, x))
      .sort((a, b) => b.hours - a.hours || b.now - a.now)
      .slice(0, MORE_GAMES);
    return hubPage(request, reply, deps, {
      title: g.name,
      heading: false,
      back: { href: PREFIX, label: "Games" },
      signedIn,
      body: html`${failedNote(g)}${gamePage({
        row: row(c, g),
        hot: c.hot.has(g.id),
        today: day,
        more,
        member,
        signedIn,
        followed: followed(follows, g.id),
        players,
        note,
        zone: ctx.time_zone,
        moved: request.query.moved === "1",
      })}`,
    });

    function failedNote(game: Game): Html | "" {
      const on = notSaved(request.query, game.id);
      return on === null ? "" : notSavedNote(game.name, on);
    }
  });

  const star = (on: boolean) => async (request: FastifyRequest<P>, reply: FastifyReply) => {
    checkOn(request);
    const asked = request.params.game;
    const q = request.query.q;
    const fromGame = request.query.back === "game";
    const back = (id: string) =>
      fromGame ? `${PREFIX}${id}` : `${PREFIX}${q ? `?q=${encodeURIComponent(q)}` : ""}`;
    const session = await caller(deps, request);
    if (session === null) return reply.redirect(signInTo(back(asked)), 303);
    // A page opened before a crew merge: the follow goes where Notify moved the old ones.
    const g = await mergedEnd(deps, asked);
    if (g === null) return notListed(request, reply, true);
    const id = g.id;
    const here = back(id);
    const saved = await deps.person.follow(askerOf(request.headers), id, on);
    const sep = here.includes("?") ? "&" : "?";
    // Notify's follow limit (409) or Notify not answering: say so, never "You follow".
    if (!saved) return reply.redirect(`${here}${sep}not${on ? "" : "un"}followed=${id}`, 303);
    if (!on || fromGame) return reply.redirect(here, 303);
    return reply.redirect(`${here}${sep}followed=${id}`, 303);
  };
  app.post<P>("/:game/follow", star(true));
  app.post<P>("/:game/unfollow", star(false));

  // "How you hear it" (sheet 04): Done saves the two switches as Notify's `game` channels.
  app.post<P & { Body: Record<string, string | undefined> }>(
    "/:game/hearing",
    async (request, reply) => {
      checkOn(request);
      const session = await caller(deps, request);
      if (session === null) return reply.redirect(signInTo(PREFIX), 303);
      const form = request.body;
      const saved = await deps.person.setHearing(askerOf(request.headers), {
        push: form.push === "1",
        discord_dm: form.discord_dm === "1",
      });
      return reply.redirect(saved ? PREFIX : `${PREFIX}?hearing=failed`, 303);
    },
  );

  function notListed(request: FastifyRequest, reply: FastifyReply, signedIn: boolean) {
    // E4: a link to an ignored game never names it again.
    return hubPage(request, reply, deps, {
      title: "Games",
      heading: false,
      signedIn,
      status: 404,
      back: { href: PREFIX, label: "Games" },
      body: state({
        mark: "?",
        kind: "unknown",
        title: "Not listed here",
        text: "The organisers took this game off the list at this event, or it is not a game here.",
        action: html`<a class="lanstage-button lanstage-button--secondary" href="${PREFIX}"
          >All games</a
        >`,
        h1: true,
      }),
    });
  }
}

/** The crew's note, through the games API with the person's own session (members only). */
async function readNote(
  app: FastifyInstance,
  request: FastifyRequest,
  id: string,
): Promise<Note | null> {
  const res = await app.inject({
    method: "GET",
    url: `/api/games/catalogue/${id}/note`,
    headers: {
      host: request.headers.host ?? "",
      cookie: request.headers.cookie ?? "",
      ...(request.headers["x-forwarded-for"] === undefined
        ? {}
        : { "x-forwarded-for": request.headers["x-forwarded-for"] }),
    },
  });
  return res.statusCode === 200 ? res.json<Note>() : null;
}
