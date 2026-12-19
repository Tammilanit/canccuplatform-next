/**
 * The crew page (contracts/tournament.md, The crew page): each tournament's sessions, and each
 * session as the game master's timeline with its knobs and the team maker. The run's buttons go
 * to matches as the person pressing them (ops.ts); the session's own knobs go to this API.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { dayLabel, html, timeLabel } from "@lanstage/ui";
import type { AppDeps } from "../http.js";
import { mustSession } from "../store.js";
import type { Loaded } from "../store.js";
import type { TournamentRow } from "../types.js";
import { sessionName } from "../views.js";
import { knobs } from "./knobs-views.js";
import type { JoinRequest, Roster } from "./knobs-views.js";
import { PREFIX, asPerson, back, crewCtx, crewPage, formText, isLead, viaApi } from "./kit.js";
import { opOf } from "./ops.js";
import { teamMaker } from "./teams-views.js";
import type { TeamMaker } from "./teams-views.js";
import { sessionList, STATUS } from "./sessions-list.js";
import { gameLinksOf } from "./game-links.js";
import { gameLinksView } from "./game-links-view.js";
import { howToPlay } from "./my-sessions-view.js";
import { runnerCard, timeline } from "./timeline-views.js";

type P = {
  Params: { session: string; user?: string; request?: string };
  Querystring: { t?: string };
};
const TEAM_OPS = new Set(["build", "swap", "place", "pin", "apart", "unapart"]);
async function tournaments(deps: AppDeps): Promise<TournamentRow[]> {
  return deps.db.tenant(async (c) => {
    const { rows } = await c.query(
      `SELECT * FROM tournament_tournaments ORDER BY is_default DESC, created_at, id`,
      [],
    );
    return rows as unknown as TournamentRow[];
  });
}

/** The tournament a page is about: `?t=`, else the default. */
export async function chosen(
  deps: AppDeps,
  request: FastifyRequest<{ Querystring: { t?: string } }>,
) {
  const all = await tournaments(deps);
  return { all, t: all.find((x) => x.id === request.query.t) ?? all[0] };
}

/** The tournaments as links, when there is more than one (P8). */
export const switcher = (all: TournamentRow[], t: TournamentRow | undefined, path: string) =>
  all.length < 2
    ? ""
    : html`<nav class="lanstage-cluster trn-switch" aria-label="Tournaments">
        ${all.map((x) => html`<a class="lanstage-button lanstage-button--${x.id === t?.id ? "primary" : "secondary"}" href="${PREFIX}${path}?t=${x.id}">${x.name}</a>`)}
      </nav>`;

export function crewPages(app: FastifyInstance, deps: AppDeps): void {
  app.get<P>("/crew", async (request, reply) => {
    const c = await crewCtx(deps, request);
    const { all, t } = await chosen(deps, request);
    const sessions =
      t === undefined
        ? []
        : await deps.db.tenant(async (db) => {
            const { rows } = await db.query(
              `SELECT id FROM tournament_sessions WHERE tournament_id = $1 ORDER BY starts_at, id`,
              [t.id],
            );
            const out: Loaded[] = [];
            for (const { id } of rows as { id: string }[]) out.push(await mustSession(db, id));
            return out;
          });
    return crewPage(request, reply, deps, c, {
      title: t?.name ?? "Tournament",
      tab: "sessions",
      description:
        "Each session is one game of the tournament. Open one to run it from its timeline.",
      ...(isLead(c)
        ? {
            actions: html`<a
                class="lanstage-button lanstage-button--secondary"
                href="${PREFIX}crew/settings#clone"
                >Copy from the last event</a
              ><a
                class="lanstage-button lanstage-button--primary"
                href="${PREFIX}crew/new${t ? `?t=${t.id}` : ""}"
                >New session</a
              >`,
          }
        : {}),
      body: html`${switcher(all, t, "crew")}${sessionList(c.zone, sessions, isLead(c))}`,
    });
  });

  app.get<P>("/crew/sessions/:session", async (request, reply) => {
    const c = await crewCtx(deps, request);
    const l = await deps.db.tenant((db) => mustSession(db, request.params.session));
    const run = await deps.matches.run(c.tenant, l.s.run_id);
    const joins = await deps.db.tenant(async (db) => {
      const { rows } = await db.query(
        `SELECT id, name, state FROM tournament_join_requests WHERE session_id = $1 ORDER BY created_at`,
        [l.s.id],
      );
      return rows as unknown as JoinRequest[];
    });
    const rosters = await deps.matches.asCrew(
      asPerson(request),
      "GET",
      `${run.id}/rosters`,
      undefined,
      undefined,
    );
    const at = new Date(l.s.starts_at).toISOString();
    const over = l.s.status === "finished" || l.s.status === "cancelled";
    const places = await deps.db.tenant(async (db) => {
      const { rows } = await db.query(
        `SELECT DISTINCT place FROM tournament_sessions WHERE place IS NOT NULL ORDER BY place`,
        [],
      );
      return (rows as { place: string }[]).map((r) => r.place);
    });
    const links = await gameLinksOf(deps, request, c.session.userId, [l.s.game_id]);
    const s = l.s.settings;
    const format =
      s.template === null
        ? l.s.mode === "solo_rounds"
          ? `solo over ${String(s.rounds)} rounds`
          : l.s.mode === "team_best_of_n"
            ? `best of ${String(s.best_of)}`
            : "one match"
        : s.template.replace("_", " ");
    return crewPage(request, reply, deps, c, {
      title: sessionName(l.s),
      wide: true,
      crumb: { href: `${PREFIX}crew?t=${l.s.tournament_id}`, label: l.t.name },
      description: `${dayLabel(at, c.zone)} ${timeLabel(at, c.zone)} · ${format} · ${s.team_size > 1 ? `teams of ${String(s.team_size)}` : "solo"} · ${STATUS[l.s.status] ?? l.s.status}`,
      actions: html`${over ? "" : runnerCard(`crew/sessions/${l.s.id}`, run.runner, { me: c.session.userId, zone: c.zone, role: isLead(c) ? "lead" : "crew" })}${howToPlay(l.s.instructions_url, "lanstage-button lanstage-button--secondary")}${
        isLead(c)
          ? html`<a
              class="lanstage-button lanstage-button--secondary"
              href="${PREFIX}crew/sessions/${l.s.id}/edit"
              >Set up</a
            >`
          : ""
      }`,
      body: html`${gameLinksView(links.get(l.s.game_id ?? ""))}
        <div class="trn-desk">
          <div class="trn-desk__main">${timeline(l, run, c.zone, c.session.userId)}</div>
          ${knobs(l, run, {
            joins,
            rosters: rosters.status === 200 ? ((rosters.body.rosters ?? []) as Roster[]) : [],
            now: deps.now(),
            places,
          })}
        </div>`,
    });
  });

  app.get<P & { Querystring: { how?: string } }>(
    "/crew/sessions/:session/teams",
    async (request, reply) => {
      const c = await crewCtx(deps, request);
      const l = await deps.db.tenant((db) => mustSession(db, request.params.session));
      const run = await deps.matches.run(c.tenant, l.s.run_id);
      const extra = await deps.matches.asCrew(
        asPerson(request),
        "GET",
        `${run.id}/team-maker`,
        undefined,
        undefined,
      );
      return crewPage(request, reply, deps, c, {
        title: "Make the teams",
        wide: true,
        crumb: { href: `${PREFIX}crew/sessions/${l.s.id}`, label: sessionName(l.s) },
        description: `${sessionName(l.s)} · ${String(run.entrants.length)} signed up · team size ${String(l.s.settings.team_size)}`,
        body: teamMaker(
          `crew/sessions/${l.s.id}`,
          run,
          extra.status === 200 ? (extra.body as unknown as TeamMaker) : null,
          (["random", "balanced", "hand"] as const).find((h) => h === request.query.how) ?? null,
        ),
      });
    },
  );

  // A run's button: one operation of ops.ts, to matches as the person, with the form's key.
  app.post<P>("/crew/sessions/:session", async (request, reply) => {
    const c = await crewCtx(deps, request);
    const l = await deps.db.tenant((db) => mustSession(db, request.params.session));
    const run = await deps.matches.run(c.tenant, l.s.run_id);
    const f = (request.body ?? {}) as Record<string, unknown>;
    const op = opOf(f, run);
    const answer = await deps.matches.asCrew(
      asPerson(request),
      op.method,
      op.path,
      op.body,
      formText(request, "idempotency_key") ?? undefined,
    );
    const how = f.op === "build" ? `?how=${f.how === "random" ? "random" : "balanced"}` : "";
    const page = `crew/sessions/${l.s.id}${TEAM_OPS.has(String(f.op)) ? `/teams${how}` : ""}`;
    return back(reply, page, answer, op.done);
  });

  // The session's own knobs: this module's API, as the same person.
  const knob = (
    path: string,
    api: (
      r: FastifyRequest<P>,
    ) => [string, "POST" | "PUT" | "DELETE", Record<string, unknown> | undefined],
    done: string,
  ) => {
    app.post<P>(`/crew/sessions/:session/${path}`, async (request, reply) => {
      await crewCtx(deps, request);
      const [url, method, body] = api(request);
      const a = await viaApi(app, request, method, url, body);
      return back(reply, `crew/sessions/${request.params.session}`, a, done);
    });
  };
  const s = (r: FastifyRequest<P>) => `/api/tournament/sessions/${r.params.session}`;
  const text = (r: FastifyRequest, k: string) => formText(r, k);
  knob("close", (r) => [`${s(r)}/registration/close`, "POST", {}], "Sign-up is closed.");
  knob(
    "reopen",
    (r) => [`${s(r)}/registration/reopen`, "POST", { minutes: Number(text(r, "minutes") ?? 15) }],
    "Sign-up is open again.",
  );
  knob(
    "delay",
    (r) => [
      `${s(r)}/delay`,
      "POST",
      { minutes: Number(text(r, "minutes") ?? 0), scope: text(r, "scope") ?? "session" },
    ],
    "The times moved.",
  );
  knob(
    "cancel",
    (r) => [`${s(r)}/cancel`, "POST", { reason: text(r, "reason") }],
    "The session is cancelled.",
  );
  knob(
    "place",
    (r) => [`${s(r)}/place`, "PUT", { where: text(r, "where"), lobby_id: text(r, "lobby_id") }],
    "Saved.",
  );
  knob(
    "players",
    (r) => [
      `${s(r)}/players`,
      "POST",
      { user_id: text(r, "user_id") ?? "", name: text(r, "name") ?? "" },
    ],
    "The player is in.",
  );
  knob(
    "players/:user/remove",
    (r) => [`${s(r)}/players/${encodeURIComponent(r.params.user ?? "")}`, "DELETE", undefined],
    "Removed.",
  );
  knob(
    "join/:request",
    (r) => [
      `/api/tournament/join-requests/${encodeURIComponent(r.params.request ?? "")}/decide`,
      "POST",
      // As sent: the API refuses a missing or unknown decision, and the page shows why.
      { decision: text(r, "decision") ?? undefined },
    ],
    "Answered.",
  );
}
