/**
 * The player's pages in the hub's look: My sessions (U4, U20; mockups 21, 22) by day with one tap
 * per session, the closing chip, Remind me, the last call, Ask to join, the overlap warning and
 * "I can't make it"; and the champions page (U16), readable by anyone at the event (U15). Someone
 * signed out, or not a member, gets the sign-in link, not a place (U12 B).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { button, dayLabel, emptyState, html, icon, timeLabel } from "@canccu/ui";
import type { Html } from "@canccu/ui";
import { SIGN_IN, maybeSignedIn, tenantOf } from "../http.js";
import type { AppDeps } from "../http.js";
import { mySessions } from "../routes-me.js";
import type { SessionView } from "../views.js";
import { chosen } from "./crew.js";
import { PREFIX, back, form, hubPage, must, viaApi } from "./kit.js";

type P = { Params: { session: string }; Querystring: { t?: string } };

interface Mine {
  session: SessionView;
  registered: boolean;
  state: string | null;
  interest: boolean;
  join_request: string | null;
  closing_soon: boolean;
  overlaps: string[];
}

const signIn = html`<a
  class="canccu-button canccu-button--primary"
  href="${SIGN_IN}?next=${encodeURIComponent(PREFIX)}"
  >Sign in with Discord to play</a
>`;

function card(m: Mine, zone: string, names: Map<string, string>, signedIn: boolean): Html {
  const s = m.session;
  const base = `sessions/${s.id}`;
  const open = s.status === "registration_open";
  const full = s.places !== null && s.registered_count >= s.places && !m.registered;
  const closes = s.registration_reopened_until ?? s.registration_closes_at;
  const chip = open
    ? html`<span class="trn-chip${m.closing_soon ? " trn-chip--soon" : ""}"
        >${icon("clock")} ${s.last_call ? "Last call · " : ""}closes
        ${timeLabel(closes, zone)}</span
      >`
    : html`<span class="trn-chip"
        >${s.status === "scheduled" ? `opens ${timeLabel(s.registration_opens_at ?? closes, zone)}` : s.status === "cancelled" ? "cancelled" : s.status === "finished" ? "finished" : s.status === "running" ? "playing now" : "sign-up closed"}</span
      >`;
  let action: Html | string;
  if (!signedIn) action = "";
  else if (m.registered && m.state === "cant_make_it")
    action = html`<p class="trn-hint">You told the crew you can't make it.</p>
      ${form(`${base}/join`, button({ label: "I can make it after all", variant: "secondary" }))}`;
  else if (m.registered && (open || s.status === "registration_closed"))
    action = form(
      `${base}/leave`,
      button({ label: open ? "Leave" : "I can't make it", variant: "secondary" }),
    );
  else if (m.registered)
    action = html`<p class="trn-chip trn-chip--in">
      ${icon("check")} ${s.status === "finished" ? "You played" : "You play"}
    </p>`;
  else if (s.is_final)
    action = html`<p class="trn-hint">The final's players are the finalists.</p>`;
  else if (open && !full) action = form(`${base}/join`, button({ label: "Join" }));
  else if (open && full)
    action = html`<p class="trn-hint">Full. A place freed is the next one's.</p>`;
  else if (s.status === "registration_closed")
    action =
      m.join_request === "pending"
        ? html`<p class="trn-hint">You asked to join; the crew answers.</p>`
        : form(`${base}/ask`, button({ label: "Ask to join", variant: "secondary" }));
  else if (s.status === "scheduled")
    action = form(
      `${base}/${m.interest ? "forget" : "remind"}`,
      button({ label: m.interest ? "Don't remind me" : "Remind me", variant: "secondary" }),
    );
  else action = "";
  const overlap =
    m.registered && m.overlaps.length > 0
      ? html`<p class="trn-warn">
          ${icon("warn")} At the same time as
          ${m.overlaps.map((id) => names.get(id) ?? "another session").join(", ")}
        </p>`
      : "";
  return html`<li class="canccu-card trn-mine${m.registered ? " trn-mine--in" : ""}">
    <div class="trn-mine__head">
      <span class="trn-mine__time">${timeLabel(s.starts_at, zone)}</span
      ><span class="trn-mine__name">${s.name}</span
      >${s.is_final ? html`<span class="trn-tag">final</span>` : ""}
    </div>
    <p class="trn-mine__meta">
      ${s.tournament.name} ·
      ${s.settings.team_size > 1 ? `teams of ${String(s.settings.team_size)}, you sign up alone` : "solo"}
      · ${String(s.registered_count)}${s.places === null ? "" : ` of ${String(s.places)}`} signed up
    </p>
    <div class="trn-mine__row">${chip}${action}</div>
    ${overlap}
  </li>`;
}

export function hubPages(app: FastifyInstance, deps: AppDeps): void {
  app.get("/", async (request, reply) => {
    const session = await maybeSignedIn(deps, request);
    const zone = tenantOf(request).time_zone;
    const days = await deps.db.tenant((c) =>
      mySessions(c, session?.userId ?? "", zone, deps.now()),
    );
    const items = days.flatMap((d) => d.sessions as Mine[]);
    const names = new Map(items.map((m) => [m.session.id, m.session.name]));
    const body =
      items.length === 0
        ? emptyState({
            icon: "flag",
            title: "No sessions yet",
            text: "The tournament's sessions show here once the crew adds them.",
          })
        : html`${
            session === null
              ? html`<div class="trn-signin">
                  <p>
                    Only members of the event's Discord server play: sign in with Discord to take a
                    place.
                  </p>
                  ${signIn}
                </div>`
              : ""
          }
          ${days.map(
            (d) =>
              html`<section class="trn-day">
                <h2 class="trn-day__title">
                  ${dayLabel((d.sessions as Mine[])[0]?.session.starts_at ?? `${d.date}T12:00:00Z`, zone)}
                </h2>
                <ul class="trn-mines">
                  ${(d.sessions as Mine[]).map((m) => card(m, zone, names, session !== null))}
                </ul>
              </section>`,
          )}`;
    return hubPage(request, reply, deps, {
      title: "My sessions",
      signedIn: session !== null,
      body,
    });
  });

  // One tap: the API's own rules (members only, places, the close), and its refusal in words.
  const tap = (
    path: string,
    api: (id: string) => [string, "PUT" | "POST" | "DELETE", Record<string, unknown> | undefined],
    done: string,
  ) => {
    app.post<P>(`/sessions/:session/${path}`, async (request: FastifyRequest<P>, reply) => {
      const [url, method, body] = api(request.params.session);
      const a = await viaApi(app, request, method, url, body);
      if (a.status === 401 || a.status === 403)
        return reply.redirect(`${SIGN_IN}?next=${encodeURIComponent(PREFIX)}`, 303);
      return back(reply, "", a, done);
    });
  };
  const s = (id: string) => `/api/tournament/sessions/${id}`;
  tap("join", (id) => [`${s(id)}/registration/me`, "PUT", { registered: true }], "You are in.");
  tap(
    "leave",
    (id) => [`${s(id)}/registration/me`, "PUT", { registered: false }],
    "Done: the crew sees it.",
  );
  tap(
    "remind",
    (id) => [`${s(id)}/interest/me`, "PUT", {}],
    "We remind you before sign-up closes.",
  );
  tap("forget", (id) => [`${s(id)}/interest/me`, "DELETE", undefined], "No reminder.");
  tap("ask", (id) => [`${s(id)}/join-requests`, "POST", {}], "The crew sees your ask.");

  app.get<P>("/champions", async (request, reply) => {
    const session = await maybeSignedIn(deps, request);
    const zone = tenantOf(request).time_zone;
    const { t } = await chosen(deps, request);
    if (t === undefined)
      return hubPage(request, reply, deps, {
        title: "Champions",
        signedIn: session !== null,
        body: emptyState({
          icon: "flag",
          title: "No champions yet",
          text: "The final crowns them.",
        }),
      });
    const page = must(
      await viaApi(app, request, "GET", `/api/tournament/tournaments/${t.id}/champions`),
    );
    const final = page.final as {
      session: SessionView;
      podium: { rank: number; name: string }[];
    } | null;
    const photos = page.photos as { slot: string; url: string }[];
    const sessions = page.sessions as { session: SessionView; winners: { name: string }[] }[];
    const photo = (slot: string) => photos.find((p) => p.slot === slot);
    const body = html`${
        final === null
          ? html`<p class="trn-hint">The final has not been played yet.</p>`
          : html`<ol class="trn-podium">
                ${final.podium.map((r) => {
                  const p = photo(r.rank === 1 ? "winner" : r.rank === 2 ? "second" : "third");
                  return html`<li
                    class="canccu-card trn-podium__place trn-podium__place--${String(r.rank)}"
                  >
                    ${p === undefined ? "" : html`<img src="${p.url}" alt="${r.name}" />`}<span
                      class="trn-podium__rank"
                      >${String(r.rank)}.</span
                    ><span class="trn-podium__name">${r.name}</span>
                  </li>`;
                })}
              </ol>
              ${photo("moment") === undefined ? "" : html`<img class="trn-moment" src="${photo("moment")?.url ?? ""}" alt="The final's moment" />`}`
      }
      <h2 class="trn-day__title">Each session's winners</h2>
      <ul class="trn-mines">
        ${sessions.map(
          (x) =>
            html`<li class="canccu-card trn-mine">
              <div class="trn-mine__head">
                <span class="trn-mine__time">${dayLabel(x.session.starts_at, zone)}</span
                ><span class="trn-mine__name">${x.session.name}</span>
              </div>
              <p class="trn-mine__meta">
                Won by ${x.winners.map((w) => w.name).join(", ") || "nobody yet"}
              </p>
            </li>`,
        )}
      </ul>`;
    return hubPage(request, reply, deps, {
      title: `${t.name}: champions`,
      signedIn: session !== null,
      body,
    });
  });
}
