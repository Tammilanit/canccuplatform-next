/**
 * The lead's set-up (contracts/tournament.md, Sessions and Tournaments): a session's form, with
 * the bracket preview for its sign-ups as they are now (mockup plan-bracket-preview), and the
 * tournament's settings, a new tournament and the clone from the series.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError } from "@lanstage/kit";
import { button, html } from "@lanstage/ui";
import type { CatalogueGame } from "../games.js";
import { tenantOf } from "../http.js";
import type { AppDeps } from "../http.js";
import { DEFAULT_SETTINGS, mustSession } from "../store.js";
import { sessionName } from "../views.js";
import { chosen, switcher } from "./crew.js";
import type { ReaderStatus } from "../reader-key.js";
import { PREFIX, back, crewCtx, crewPage, form, formText, isLead, must, viaApi } from "./kit.js";
import type { PageCtx } from "./kit.js";
import { readerCard } from "./reader-views.js";
import { moreTournaments, settingsForm } from "./settings-views.js";
import { sessionBody, sessionForm } from "./setup-form.js";
import type { Preview } from "./setup-format.js";

/** The event's catalogue games, in the catalogue's own order; none when the games module is silent. */
const catalogueOf = async (deps: AppDeps, request: FastifyRequest): Promise<CatalogueGame[]> =>
  (await deps.games.catalogue(tenantOf(request).tenant_id)) ?? [];

type P = { Params: { session: string }; Querystring: { t?: string; sizes?: string } };

const knownPlaces = (deps: AppDeps): Promise<string[]> =>
  deps.db.tenant(async (c) => {
    const { rows } = await c.query(
      `SELECT DISTINCT place FROM tournament_sessions WHERE place IS NOT NULL ORDER BY place`,
      [],
    );
    return (rows as { place: string }[]).map((r) => r.place);
  });

const lead = async (deps: AppDeps, request: FastifyRequest): Promise<PageCtx> => {
  const c = await crewCtx(deps, request);
  if (!isLead(c)) throw new KitError("missing right", { status: 403, code: "missing_right" });
  return c;
};

const TIMINGS = ["champion_minutes", "finalist_intro_minutes", "finalist_card_seconds"];
const timingsOf = (text: (k: string) => string | null): Record<string, number> =>
  Object.fromEntries(TIMINGS.flatMap((k) => (text(k) === null ? [] : [[k, Number(text(k))]])));

export function setupPages(app: FastifyInstance, deps: AppDeps): void {
  app.get<P>("/crew/new", async (request, reply) => {
    const c = await lead(deps, request);
    const { t } = await chosen(deps, request);
    return crewPage(request, reply, deps, c, {
      title: "New session",
      crumb: { href: `${PREFIX}crew`, label: t?.name ?? "Tournament" },
      description:
        "One game of the tournament: its time, mode and format. Its run is made with it.",
      body: sessionForm({
        action: "crew/new",
        s: null,
        zone: c.zone,
        tournament: t?.id,
        catalogue: await catalogueOf(deps, request),
        preview: null,
        points: (t?.settings ?? DEFAULT_SETTINGS).points,
        lobbyMinutes: (t?.settings ?? DEFAULT_SETTINGS).lobby_minutes,
        places: await knownPlaces(deps),
      }),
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
    const made = (a.body.session as { id: string }).id;
    // The create call takes no place: the form's place is a second, small change to the session.
    const where = formText(request, "where_new") ?? formText(request, "where");
    const placed =
      where === null
        ? a
        : await viaApi(app, request, "PATCH", `/api/tournament/sessions/${made}`, { where });
    return back(reply, `crew/sessions/${made}`, placed, "The session is made.");
  });

  app.get<P>("/crew/sessions/:session/edit", async (request, reply) => {
    const c = await lead(deps, request);
    const l = await deps.db.tenant((db) => mustSession(db, request.params.session));
    const sizes = [1, 2, 3, 4, 5, l.s.settings.team_size];
    const preview = await viaApi(
      app,
      request,
      "GET",
      `/api/tournament/sessions/${l.s.id}/preview?team_sizes=${[...new Set(sizes)].join(",")}`,
    );
    return crewPage(request, reply, deps, c, {
      title: `Set up ${sessionName(l.s)}`,
      wide: true,
      crumb: { href: `${PREFIX}crew/sessions/${l.s.id}`, label: sessionName(l.s) },
      description:
        "The mode and format until Lock; the times any time. The preview shows how the sign-ups split.",
      body: html`${sessionForm({
          action: `crew/sessions/${l.s.id}/edit`,
          s: l.s,
          zone: c.zone,
          tournament: undefined,
          catalogue: await catalogueOf(deps, request),
          preview: preview.status === 200 ? (preview.body as unknown as Preview) : null,
          points: l.t.settings.points,
          lobbyMinutes: l.t.settings.lobby_minutes,
          places: await knownPlaces(deps),
        })}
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
    const here = tenantOf(request).tenant_id;
    const earlier = (await deps.series(request.headers.host ?? "", request.headers.cookie ?? ""))
      .filter((e) => e.caller_is_admin && e.id !== here)
      .map((e) => ({ id: e.id, name: e.name }));
    const reader = must(
      await viaApi(app, request, "GET", "/api/tournament/reader"),
    ) as unknown as ReaderStatus;
    return crewPage(request, reply, deps, c, {
      title: "Settings",
      tab: "settings",
      description:
        "Each tournament's points, finals and timings; a new tournament; the clone from the last event of the series.",
      // The tournament's own settings in one wide card; the other two cards share the band below.
      body: html`${switcher(all, t, "crew/settings")}${t === undefined ? "" : settingsForm(t)}
        <div class="lanstage-band trn-settings-band">
          ${moreTournaments(earlier)}${readerCard(reader, c)}
        </div>`,
    });
  });
  app.post<P>("/crew/settings", async (request, reply) => {
    await lead(deps, request);
    const t = formText(request, "tournament_id") ?? "";
    const n = (k: string) => Number(formText(request, k) ?? 0);
    const ranks: number[] = [];
    for (let i = 1; formText(request, `rank_${String(i)}`) !== null; i++)
      ranks.push(n(`rank_${String(i)}`));
    const a = await viaApi(app, request, "PATCH", `/api/tournament/tournaments/${t}`, {
      name: formText(request, "name"),
      reason: formText(request, "reason"),
      settings: {
        points: { ranks, rest: n("rest"), no_show: n("no_show") },
        final_size: n("final_size"),
        lobby_minutes: n("lobby_minutes"),
        last_call_minutes: n("last_call_minutes"),
        // A form drawn before #1184 has no timings: the saved ones stand.
        ...timingsOf((k) => formText(request, k)),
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
