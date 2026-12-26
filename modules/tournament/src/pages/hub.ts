/**
 * The player's pages in the hub's look: My sessions (U4, U20; mockups 21, 22) by day with one tap
 * per session, the closing chip, Remind me, the last call, Ask to join, the overlap warning and
 * "I can't make it"; and the champions page (U16), readable by anyone at the event (U15). Someone
 * signed out, or not a member, gets the sign-in link, not a place (U12 B).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { SqlClient } from "@lanstage/kit";
import { emptyState, html } from "@lanstage/ui";
import { SIGN_IN, maybeSignedIn, tenantOf } from "../http.js";
import type { AppDeps } from "../http.js";
import { gameLinksOf } from "./game-links.js";
import { playerCards } from "../player-card.js";
import type { StandingRow } from "../points.js";
import { mySessions } from "../routes-me.js";
import { readNotSent, retryOwnScreens } from "../screen-register.js";
import { mustSession } from "../store.js";
import { isBracket, singleMatchId } from "../views.js";
import type { SessionView } from "../views.js";
import { championsView } from "./champions-view.js";
import { correctionsNote } from "./corrections-view.js";
import type { Champions } from "./champions-view.js";
import { chosen } from "./crew.js";
import { PREFIX, asPerson, back, must, sending, viaApi } from "./kit.js";
import { hubPage } from "./hub-page.js";
import { refusalIn, wordsFor } from "./messages.js";
import type { MessageKey, Translate } from "./messages.js";
import { scoringNow } from "./footage.js";
import { footageAsk } from "./share-views.js";
import { days } from "./my-sessions-view.js";
import { playingMatch } from "./sample-shot.js";
import { sendImage } from "./scoring.js";
import { notSentNotice } from "./scoring-parts.js";
import type { Mine } from "./my-sessions-view.js";

type P = { Params: { session: string }; Querystring: { t?: string } };

const signIn = (t: Translate) =>
  html`<a
    class="lanstage-button lanstage-button--primary"
    href="${SIGN_IN}?next=${encodeURIComponent(PREFIX)}"
    >${t("hub.sign_in_to_play")}</a
  >`;

export function hubPages(app: FastifyInstance, deps: AppDeps): void {
  app.get("/", async (request, reply) => {
    const session = await maybeSignedIn(deps, request);
    const t = await wordsFor(deps, request);
    // Score screens this player sent that matches has not taken yet (screen-register.ts).
    if (session !== null) await retryOwnScreens(deps, asPerson(request), session.userId);
    const zone = tenantOf(request).time_zone;
    const notSent =
      session === null ? null : await readNotSent(deps, session.userId, request.method);
    const notice = notSentNotice(notSent?.list ?? [], zone, t);
    const [daysList, scoring, sample] = await deps.db.tenant(async (c) => {
      const list = await mySessions(c, session?.userId ?? "", zone, deps.now());
      // The dev sample link only where the sample route will find the player's match in play.
      const withSample = new Set<string>();
      if (deps.devReader !== undefined && session !== null)
        for (const m of list.flatMap((d) => d.sessions as Mine[]))
          if (m.registered && m.session.status === "running") {
            const l = await mustSession(c, m.session.id);
            if (playingMatch(l, session.userId) !== undefined) withSample.add(m.session.id);
          }
      return [
        list,
        session === null ? [] : await scoringNow(c, session.userId),
        withSample,
      ] as const;
    });
    const items = daysList.flatMap((d) => d.sessions as Mine[]);
    const links = await gameLinksOf(
      deps,
      request,
      session?.userId ?? null,
      items.map((m) => m.session.game.id),
    );
    const names = new Map(items.map((m) => [m.session.id, m.session.name]));
    const list =
      items.length === 0
        ? emptyState({
            icon: "flag",
            title: t("hub.empty_title"),
            text: t("hub.empty_text"),
          })
        : html`${footageAsk(scoring, t)}
            <p class="trn-hint">${t("hub.hint")}</p>
            ${
              session === null
                ? html`<div class="trn-signin">
                    <p>${t("hub.members_only")}</p>
                    ${signIn(t)}
                  </div>`
                : ""
            }
            ${days(daysList, { zone, names, signedIn: session !== null, sample, links, t })}
            <p class="trn-links">
              <a href="${PREFIX}standings">${t("hub.standings")}</a> ·
              <a href="${PREFIX}footage">${t("hub.share")}</a> ·
              <a href="${PREFIX}champions">${t("hub.champions")}</a>
            </p>`;
    await notSent?.told();
    return hubPage(request, reply, deps, {
      title: t("hub.title"),
      session,
      t,
      body: html`${notice}${list}`,
    });
  });

  // One tap: the API's own rules (members only, places, the close), and its refusal in words.
  const tap = (
    path: string,
    api: (id: string) => [string, "PUT" | "POST" | "DELETE", Record<string, unknown> | undefined],
    done: MessageKey,
  ) => {
    app.post<P>(`/sessions/:session/${path}`, async (request: FastifyRequest<P>, reply) => {
      const [url, method, body] = api(request.params.session);
      const a = await viaApi(app, request, method, url, body);
      if (a.status === 401 || a.status === 403)
        return reply.redirect(`${SIGN_IN}?next=${encodeURIComponent(PREFIX)}`, 303);
      const t = await wordsFor(deps, request);
      return back(reply, "", refusalIn(t, a), t(done));
    });
  };
  const s = (id: string) => `/api/tournament/sessions/${id}`;
  tap("join", (id) => [`${s(id)}/registration/me`, "PUT", { registered: true }], "done.join");
  tap("leave", (id) => [`${s(id)}/registration/me`, "PUT", { registered: false }], "done.leave");
  tap("remind", (id) => [`${s(id)}/interest/me`, "PUT", {}], "done.remind");
  tap("forget", (id) => [`${s(id)}/interest/me`, "DELETE", undefined], "done.forget");
  tap("ask", (id) => [`${s(id)}/join-requests`, "POST", {}], "done.ask");

  // A player's score screen (D26 B): a draft in the game master's queue for their current match.
  app.post<P>("/sessions/:session/screen", async (request: FastifyRequest<P>, reply) => {
    const me = await maybeSignedIn(deps, request);
    if (me === null) return reply.redirect(`${SIGN_IN}?next=${encodeURIComponent(PREFIX)}`, 303);
    const t = await wordsFor(deps, request);
    const l = await deps.db.tenant((c) => mustSession(c, request.params.session));
    const mine = playingMatch(l, me.userId);
    const match = isBracket(l.s) ? (mine?.id ?? "") : singleMatchId(l.s.id);
    const a = await sendImage(
      app,
      request,
      `${s(l.s.id)}/matches/${encodeURIComponent(match)}/score-screens?as=player`,
      t("refusal.no_file"),
    );
    const done = t(sending(a) ? "done.screen_sending" : "done.screen_sent");
    return back(reply, "", refusalIn(t, a), done);
  });

  app.get<P>("/standings", async (request, reply) => {
    const session = await maybeSignedIn(deps, request);
    const w = await wordsFor(deps, request);
    const { t } = await chosen(deps, request);
    const answer =
      t === undefined
        ? { standings: [], corrections: [] }
        : must(await viaApi(app, request, "GET", `/api/tournament/tournaments/${t.id}/standings`));
    const rows = answer.standings as StandingRow[];
    const cut = t?.settings.final_size ?? 0;
    const me = (r: StandingRow) => r.person.user_id === session?.userId;
    return hubPage(request, reply, deps, {
      title: t === undefined ? w("hub.standings") : w("standings.title", { tournament: t.name }),
      session,
      t: w,
      body:
        rows.length === 0
          ? emptyState({
              icon: "flag",
              title: w("standings.empty_title"),
              text: w("standings.empty_text"),
            })
          : html`<p class="trn-hint">${w("standings.top", { n: cut })}</p>
              <ol class="trn-ranking trn-standing">
                ${rows.map(
                  (
                    r,
                    i,
                  ) => html`${i === cut ? html`<li class="trn-cut-line">${w("standings.cut")}</li>` : ""}<li${me(r) ? html` class="trn-me"` : ""}>
                    <span class="trn-ranking__place">${String(r.rank)}${r.tied ? "=" : ""}</span
                    ><span class="trn-ranking__name">${me(r) ? w("standings.you", { name: r.person.name }) : r.person.name}</span
                    ><b>${String(r.points)}</b>
                  </li>`,
                )}
              </ol>
              ${correctionsNote(answer.corrections, w)}
              <p class="trn-links">
                <a href="${PREFIX}">${w("hub.title")}</a> ·
                <a href="${PREFIX}champions">${w("hub.champions")}</a>
              </p>`,
    });
  });

  app.get<P>("/champions", async (request, reply) => {
    const session = await maybeSignedIn(deps, request);
    const w = await wordsFor(deps, request);
    // Score screens this player sent that matches has not taken yet (screen-register.ts).
    if (session !== null) await retryOwnScreens(deps, asPerson(request), session.userId);
    const zone = tenantOf(request).time_zone;
    const notSent =
      session === null ? null : await readNotSent(deps, session.userId, request.method);
    const notice = notSentNotice(notSent?.list ?? [], zone, w);
    const { t } = await chosen(deps, request);
    if (t === undefined) {
      await notSent?.told();
      return hubPage(request, reply, deps, {
        title: w("hub.champions"),
        session,
        t: w,
        body: html`${notice}${emptyState({
          icon: "flag",
          title: w("champions.none_title"),
          text: w("champions.none_text"),
        })}`,
      });
    }
    const page = must(
      await viaApi(app, request, "GET", `/api/tournament/tournaments/${t.id}/champions`),
    );
    const finalId = (page.final as { session: SessionView } | null)?.session.id ?? null;
    const sessions = page.sessions as { session: SessionView; winners: { name: string }[] }[];
    const read = await deps.db.tenant((c) => championsRead(c, t.id, finalId));
    const data: Champions = {
      tournament: t.name,
      ...read,
      photos: page.photos as { slot: string; url: string }[],
      sessions: sessions.map((x) => ({
        name: x.session.name,
        starts_at: x.session.starts_at,
        winners: x.winners.map((w) => w.name),
      })),
    };
    await notSent?.told();
    return hubPage(request, reply, deps, {
      title: w("champions.title", { tournament: t.name }),
      session,
      t: w,
      body: html`${notice}${championsView(data, zone, w)}`,
    });
  });
}

/** What the champions API leaves out: the whole final ranking, the champion's season, the awards. */
async function championsRead(
  c: SqlClient,
  tournament: string,
  finalId: string | null,
): Promise<Pick<Champions, "ranking" | "card" | "awards">> {
  const results =
    finalId === null
      ? null
      : (
          ((await mustSession(c, finalId)).s.results ?? []) as {
            rank: number | null;
            name: string;
            user_ids: string[];
          }[]
        )
          .filter((r) => r.rank !== null)
          .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  const champion = results?.[0]?.user_ids[0];
  const first = results?.[0];
  const card =
    first === undefined
      ? null
      : ((await playerCards(c, tournament, [{ user_id: champion ?? null, name: first.name }]))[0] ??
        null);
  const { rows } = await c.query(
    `SELECT p.name AS person, p.awards, s.game_name, s.label FROM tournament_points p
     JOIN tournament_sessions s ON s.tenant_id = p.tenant_id AND s.id = p.session_id
     WHERE s.tournament_id = $1 AND s.status = 'finished' AND jsonb_array_length(p.awards) > 0
     ORDER BY s.starts_at, p.position`,
    [tournament],
  );
  return {
    ranking: results?.map((r) => ({ rank: r.rank as number, name: r.name })) ?? null,
    card,
    awards: (
      rows as { person: string; awards: { name: string }[]; game_name: string; label: string }[]
    ).flatMap((r) =>
      r.awards.map((a) => ({
        award: a.name,
        person: r.person,
        session: r.label === "" ? r.game_name : `${r.game_name} ${r.label}`,
      })),
    ),
  };
}
