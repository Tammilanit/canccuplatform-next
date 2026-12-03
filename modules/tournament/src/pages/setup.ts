/**
 * The lead's set-up (contracts/tournament.md, Sessions and Tournaments): a session's form, with
 * the bracket preview for its sign-ups as they are now (mockup plan-bracket-preview), and the
 * tournament's settings, a new tournament and the clone from the series.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError } from "@canccu/kit";
import { button, field, html } from "@canccu/ui";
import type { Html } from "@canccu/ui";
import type { CatalogueGame } from "../games.js";
import type { AppDeps } from "../http.js";
import { mustSession } from "../store.js";
import type { SessionRow, TournamentRow } from "../types.js";
import { sessionName } from "../views.js";
import { chosen, switcher } from "./crew.js";
import { PREFIX, back, crewCtx, crewPage, form, formText, isLead, viaApi } from "./kit.js";
import type { PageCtx } from "./kit.js";

/** The event's catalogue games, in the catalogue's own order; none when the games module is silent. */
const catalogueOf = async (deps: AppDeps, request: FastifyRequest): Promise<CatalogueGame[]> =>
  (await deps.games.catalogue(request.headers.host ?? "")) ?? [];

type P = { Params: { session: string }; Querystring: { t?: string; sizes?: string } };

interface Preview {
  players: number;
  sizes: {
    team_size: number;
    teams: number;
    left_over: number;
    over_limit: boolean;
    formats: {
      template: { kind: string };
      matches: number;
      rounds: number;
      byes: number;
      estimated_minutes: number;
    }[];
  }[];
}

const lead = async (deps: AppDeps, request: FastifyRequest): Promise<PageCtx> => {
  const c = await crewCtx(deps, request);
  if (!isLead(c)) throw new KitError("missing right", { status: 403, code: "missing_right" });
  return c;
};

/** A time for `datetime-local` in the event's zone, and back. */
const local = (d: Date | null, zone: string) =>
  d === null
    ? ""
    : new Intl.DateTimeFormat("sv-SE", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
        .format(new Date(d))
        .replace(" ", "T");
function fromLocal(v: string | null, zone: string): string | null {
  if (v === null) return null;
  const guess = new Date(`${v}:00Z`);
  // The zone's offset at that moment, read back from the same formatter.
  const shown = new Date(`${local(guess, zone)}:00Z`);
  return new Date(guess.getTime() - (shown.getTime() - guess.getTime())).toISOString();
}
const count = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;
const hm = (m: number) =>
  m >= 60 ? `${String(Math.floor(m / 60))} h ${String(m % 60)} min` : `${String(m)} min`;
const KINDS: Record<string, string> = {
  single_elimination: "Single elimination",
  double_elimination: "Double elimination",
  heat: "One heat",
  round_robin: "Round robin",
};

function previewView(p: Preview): Html {
  return html`<section class="canccu-card trn-preview" aria-label="Preview">
    <h2 class="canccu-card__title">${String(p.players)} signed up so far</h2>
    <p class="trn-hint">
      The preview follows each sign-up. Nothing is fixed until the teams are made.
    </p>
    ${p.sizes.map(
      (s) =>
        html`<h3 class="trn-sub">
            ${s.team_size === 1 ? "Solo" : `Teams of ${String(s.team_size)}`}:
            ${s.team_size === 1 ? count(s.teams, "player", "players") : count(s.teams, "team", "teams")}${s.left_over > 0 ? `, ${String(s.left_over)} left over` : ""}${s.over_limit ? " · over the limit of 8" : ""}
          </h3>
          <ul class="trn-formats">
            ${s.formats.map(
              (f) =>
                html`<li class="trn-format">
                  <b>${KINDS[f.template.kind] ?? f.template.kind}</b> ·
                  ${count(f.matches, "match", "matches")} ·
                  ${count(f.rounds, "round", "rounds")}${f.byes > 0 ? ` · ${count(f.byes, "bye", "byes")}` : ""}
                  · about ${hm(f.estimated_minutes)}
                </li>`,
            )}
          </ul>`,
    )}
  </section>`;
}

function sessionForm(
  action: string,
  s: SessionRow | null,
  zone: string,
  tournament: string | undefined,
  catalogue: CatalogueGame[],
): Html {
  const st = s?.settings;
  const opt = (v: string, label: string) => ({ value: v, label });
  return form(
    action,
    html`${tournament === undefined ? "" : html`<input type="hidden" name="tournament_id" value="${tournament}" />`}
      <fieldset class="canccu-field">
        <legend class="canccu-field__label">Game and time</legend>
        ${catalogue.length === 0 && s?.game_id ? html`<input type="hidden" name="game_id" value="${s.game_id}" />` : ""}
        ${catalogue.length === 0 ? "" : field({ name: "game_id", label: "Game from the catalogue", value: s?.game_id ?? "", options: [opt("", "Not in the catalogue: type its name"), ...catalogue.map((g) => opt(g.id, g.name))] })}
        ${field({ name: "game_name", label: "Game name", value: s?.game_name ?? "", hint: "Only for a game the catalogue lacks." })}
        ${field({ name: "art", label: "Art link (optional)", value: "", hint: s?.game_art_url == null ? "For a game the catalogue lacks: a Steam store link or an https image. Left empty, its art is searched by name." : "Paste a Steam store link or an https image to replace the art found." })}
        ${field({ name: "label", label: "Label", value: s?.label ?? "", hint: "Added to the game's name: 5v5, Final, Day 2." })}
        <label class="canccu-field"
          ><span class="canccu-field__label">Starts</span
          ><input
            class="canccu-input"
            type="datetime-local"
            name="starts_at"
            required
            value="${local(s?.starts_at ?? null, zone)}"
        /></label>
        <label class="canccu-field"
          ><span class="canccu-field__label">Sign-up closes</span
          ><input
            class="canccu-input"
            type="datetime-local"
            name="registration_closes_at"
            value="${local(s?.registration_closes_at ?? null, zone)}"
        /></label>
        <label class="canccu-field"
          ><span class="canccu-field__label">Ends (optional)</span
          ><input
            class="canccu-input"
            type="datetime-local"
            name="ends_at"
            value="${local(s?.ends_at ?? null, zone)}"
        /></label>
        ${field({ name: "places", label: "Places (empty: no limit)", type: "number", value: s?.places ?? "" })}
      </fieldset>
      <fieldset class="canccu-field">
        <legend class="canccu-field__label">Mode and format</legend>
        ${field({ name: "mode", label: "Mode", value: s?.mode ?? "one_match", options: [opt("one_match", "One match"), opt("team_best_of_n", "Team best of N"), opt("solo_rounds", "Solo over several rounds")] })}
        ${field({ name: "team_size", label: "Team size (1: solo)", type: "number", value: st?.team_size ?? 1 })}
        ${field({ name: "template", label: "Bracket", value: st?.template ?? "", options: [opt("", "No bracket: one match"), opt("single_elimination", "Single elimination"), opt("double_elimination", "Double elimination"), opt("heat", "One heat")] })}
        ${field({ name: "best_of", label: "Each match, best of", value: String(st?.best_of ?? 1), options: [opt("1", "1"), opt("3", "3"), opt("5", "5")] })}
        ${field({ name: "final_best_of", label: "The final, best of", value: String(st?.final_best_of ?? 1), options: [opt("1", "1"), opt("3", "3"), opt("5", "5")] })}
        ${field({ name: "third_place", label: "Third-place match", type: "checkbox", value: st?.third_place ?? false })}
        ${field({ name: "reset_final", label: "A second final if the losers' side wins", type: "checkbox", value: st?.reset_final ?? false })}
        ${field({ name: "match_minutes", label: "Match length (minutes)", type: "number", value: st?.match_minutes ?? 20 })}
        ${field({ name: "rounds", label: "Rounds (solo over several rounds)", type: "number", value: st?.rounds ?? 3 })}
        ${field({ name: "show_preset", label: "Show preset (optional)", value: s?.show_preset ?? "" })}
        ${s === null ? field({ name: "is_final", label: "This is the grand final (solo, no bracket)", type: "checkbox", value: false }) : ""}
      </fieldset>
      ${button({ label: s === null ? "Make the session" : "Save" })}`,
  );
}

/** The form's fields as the API's body. */
function sessionBody(
  request: FastifyRequest,
  zone: string,
  isNew: boolean,
): Record<string, unknown> {
  const t = (k: string) => formText(request, k);
  const n = (k: string) => (t(k) === null ? undefined : Number(t(k)));
  const on = (k: string) => t(k) !== null && t(k) !== "false";
  const closes = fromLocal(t("registration_closes_at"), zone);
  return {
    ...(isNew && t("tournament_id") !== null ? { tournament_id: t("tournament_id") } : {}),
    // A catalogue game's name is the catalogue's: send none with an id.
    game: {
      id: t("game_id"),
      ...(t("game_id") === null ? { name: t("game_name") ?? "" } : {}),
      art: t("art"),
    },
    label: t("label") ?? "",
    starts_at: fromLocal(t("starts_at"), zone),
    ...(closes === null ? {} : { registration_closes_at: closes }),
    ends_at: fromLocal(t("ends_at"), zone),
    places: n("places") ?? null,
    mode: t("mode") ?? "one_match",
    team_size: n("team_size") ?? 1,
    template: t("template"),
    ...(t("mode") === "one_match"
      ? {}
      : { best_of: n("best_of") ?? 1, final_best_of: n("final_best_of") ?? 1 }),
    third_place: on("third_place"),
    reset_final: on("reset_final"),
    match_minutes: n("match_minutes") ?? 20,
    ...(t("mode") === "solo_rounds" ? { rounds: n("rounds") ?? 3 } : {}),
    show_preset: t("show_preset"),
    ...(isNew ? { is_final: on("is_final") } : {}),
  };
}

export function setupPages(app: FastifyInstance, deps: AppDeps): void {
  app.get<P>("/crew/new", async (request, reply) => {
    const c = await lead(deps, request);
    const { t } = await chosen(deps, request);
    return crewPage(request, reply, deps, c, {
      title: "New session",
      crumb: { href: `${PREFIX}crew`, label: t?.name ?? "Tournament" },
      description:
        "One game of the tournament: its time, mode and format. Its run is made with it.",
      body: sessionForm("crew/new", null, c.zone, t?.id, await catalogueOf(deps, request)),
    });
  });
  app.post<P>("/crew/new", async (request, reply) => {
    const c = await lead(deps, request);
    const a = await viaApi(
      app,
      request,
      "POST",
      "/api/tournament/sessions",
      sessionBody(request, c.zone, true),
    );
    if (a.status >= 400) return back(reply, "crew/new", a);
    return back(
      reply,
      `crew/sessions/${(a.body.session as { id: string }).id}`,
      a,
      "The session is made.",
    );
  });

  app.get<P>("/crew/sessions/:session/edit", async (request, reply) => {
    const c = await lead(deps, request);
    const l = await deps.db.tenant((db) => mustSession(db, request.params.session));
    const sizes =
      request.query.sizes ??
      [...new Set([l.s.settings.team_size, 1, 2, 4, 5])].sort((a, b) => a - b).join(",");
    const preview = await viaApi(
      app,
      request,
      "GET",
      `/api/tournament/sessions/${l.s.id}/preview?team_sizes=${sizes}`,
    );
    return crewPage(request, reply, deps, c, {
      title: `Set up ${sessionName(l.s)}`,
      wide: true,
      crumb: { href: `${PREFIX}crew/sessions/${l.s.id}`, label: sessionName(l.s) },
      description:
        "The mode and format until Lock; the times any time. The preview shows how the sign-ups split.",
      body: html`<div class="canccu-band">
          ${sessionForm(`crew/sessions/${l.s.id}/edit`, l.s, c.zone, undefined, await catalogueOf(deps, request))}${preview.status === 200 ? previewView(preview.body as unknown as Preview) : ""}
        </div>
        <details class="trn-danger">
          <summary>Remove the session</summary>
          ${form(`crew/sessions/${l.s.id}/remove`, button({ label: "Remove it", variant: "danger" }))}
        </details>`,
    });
  });
  app.post<P>("/crew/sessions/:session/edit", async (request, reply) => {
    const c = await lead(deps, request);
    const a = await viaApi(
      app,
      request,
      "PATCH",
      `/api/tournament/sessions/${request.params.session}`,
      sessionBody(request, c.zone, false),
    );
    return back(
      reply,
      `crew/sessions/${request.params.session}${a.status >= 400 ? "/edit" : ""}`,
      a,
      "Saved.",
    );
  });
  app.post<P>("/crew/sessions/:session/remove", async (request, reply) => {
    await lead(deps, request);
    const a = await viaApi(
      app,
      request,
      "DELETE",
      `/api/tournament/sessions/${request.params.session}`,
    );
    return back(
      reply,
      a.status >= 400 ? `crew/sessions/${request.params.session}/edit` : "crew",
      a,
      "The session is removed.",
    );
  });

  app.get<P>("/crew/settings", async (request, reply) => {
    const c = await lead(deps, request);
    const { all, t } = await chosen(deps, request);
    return crewPage(request, reply, deps, c, {
      title: "Settings",
      tab: "settings",
      description:
        "Each tournament's points, finals and timings; a new tournament; the clone from the last event of the series.",
      body: html`${switcher(all, t, "crew/settings")}
        <div class="canccu-band">
          ${t === undefined ? "" : settingsForm(t)}${newTournament()}${cloneForm()}
        </div>`,
    });
  });
  app.post<P>("/crew/settings", async (request, reply) => {
    await lead(deps, request);
    const t = formText(request, "tournament_id") ?? "";
    const n = (k: string) => Number(formText(request, k) ?? 0);
    const ranks = (formText(request, "ranks") ?? "")
      .split(/[ ,]+/)
      .filter((x) => x !== "")
      .map(Number);
    const a = await viaApi(app, request, "PATCH", `/api/tournament/tournaments/${t}`, {
      name: formText(request, "name"),
      reason: formText(request, "reason"),
      settings: {
        points: { ranks, rest: n("rest") },
        final_size: n("final_size"),
        lobby_minutes: n("lobby_minutes"),
        last_call_minutes: n("last_call_minutes"),
      },
    });
    return back(reply, `crew/settings?t=${t}`, a, "Saved.");
  });
  app.post<P>("/crew/tournaments", async (request, reply) => {
    await lead(deps, request);
    const a = await viaApi(app, request, "POST", "/api/tournament/tournaments", {
      name: formText(request, "name") ?? "",
    });
    return back(
      reply,
      a.status >= 400 ? "crew/settings" : `crew?t=${(a.body.tournament as { id: string }).id}`,
      a,
      "The tournament is made.",
    );
  });
  app.post<P>("/crew/clone", async (request, reply) => {
    await lead(deps, request);
    const days = Number(formText(request, "shift_days") ?? 0);
    const a = await viaApi(app, request, "POST", "/api/tournament/clone", {
      source_tenant_id: formText(request, "source_tenant_id") ?? "",
      shift_seconds: Math.round(days * 86400),
    });
    return back(reply, a.status >= 400 ? "crew/settings" : "crew", a, "Cloned.");
  });
}

function settingsForm(t: TournamentRow): Html {
  const s = t.settings;
  return html`<div class="canccu-card">
    <h2 class="canccu-card__title">${t.name}</h2>
    ${form(
      "crew/settings",
      html`<input type="hidden" name="tournament_id" value="${t.id}" />
        ${field({ name: "name", label: "Name", value: t.name })}
        ${field({ name: "ranks", label: "Points by place", value: s.points.ranks.join(", "), hint: "1st, 2nd, … The default: 3, 2." })}
        ${field({ name: "rest", label: "Points for everyone else who played", type: "number", value: s.points.rest })}
        ${field({ name: "final_size", label: "Finalists", type: "number", value: s.final_size })}
        ${field({ name: "lobby_minutes", label: "The lobby opens (minutes before)", type: "number", value: s.lobby_minutes })}
        ${field({ name: "last_call_minutes", label: "Last call (minutes before the close)", type: "number", value: s.last_call_minutes })}
        ${field({ name: "reason", label: "Why the points change (needed after publishing)" })}
        ${button({ label: "Save" })}`,
    )}
  </div>`;
}

const newTournament = () =>
  html`<div class="canccu-card">
    <h2 class="canccu-card__title">Another tournament</h2>
    <p class="trn-hint">Each has its own sessions and standings; a player may enter several.</p>
    ${form(
      "crew/tournaments",
      html`${field({ name: "name", label: "Name", required: true })}${button({ label: "Make it", variant: "secondary" })}`,
    )}
  </div>`;

const cloneForm = () =>
  html`<div class="canccu-card">
    <h2 class="canccu-card__title">Clone from the series</h2>
    <p class="trn-hint">
      Into an event with no tournament yet: the tournaments and sessions, shifted; never sign-ups or
      results.
    </p>
    ${form(
      "crew/clone",
      html`${field({ name: "source_tenant_id", label: "The earlier event's id", required: true })}${field({ name: "shift_days", label: "Shift by (days)", type: "number", value: 365 })}${button({ label: "Clone", variant: "secondary" })}`,
    )}
  </div>`;
