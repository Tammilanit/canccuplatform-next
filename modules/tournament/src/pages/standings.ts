/**
 * Standings and the final (mockup 08): the table with its cut line, tie callout and tie-break, Export
 * CSV and Show on the screens, the finalists as player cards, and the champions' photo tiles.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import { KitError } from "@canccu/kit";
import { button, emptyState, html } from "@canccu/ui";
import type { Html } from "@canccu/ui";
import { checkWritable } from "../http.js";
import type { AppDeps } from "../http.js";
import { MAX_PHOTO_BYTES } from "../photos.js";
import { playerCards } from "../player-card.js";
import type { PlayerCard } from "../player-card.js";
import { leaderboardChanged, standingsOf } from "../points.js";
import type { StandingRow } from "../points.js";
import type { TournamentRow } from "../types.js";
import { chosen, switcher } from "./crew.js";
import { playerCardView } from "./player-card-view.js";
import {
  PREFIX,
  back,
  crewCtx,
  crewPage,
  form,
  formKey,
  formText,
  isLead,
  must,
  press,
  viaApi,
} from "./kit.js";

type P = { Params: { slot: string }; Querystring: { t?: string } };
const SLOTS: [string, string][] = [
  ["winner", "Winner"],
  ["second", "Second"],
  ["third", "Third"],
  ["moment", "The moment"],
];

/** How far a person moved since before the latest session: ▲ up, ▼ down, – the same. */
function trend(now: StandingRow, before: Map<string, number>): Html | string {
  const id = now.person.user_id;
  const was = id === null ? undefined : before.get(id);
  if (was === undefined) return "";
  const moved = was - now.rank;
  return moved > 0
    ? html`<span class="trn-trend trn-trend--up" title="Up from ${String(was)}"
        >▲${String(moved)}</span
      >`
    : moved < 0
      ? html`<span class="trn-trend trn-trend--down" title="Down from ${String(was)}"
          >▼${String(-moved)}</span
        >`
      : html`<span class="trn-trend" title="No change">–</span>`;
}

function table(rows: StandingRow[], cut: number, before: Map<string, number>): Html {
  if (rows.length === 0)
    return emptyState({
      icon: "flag",
      title: "No points yet",
      text: "Each finished session gives its players points; the standings fill in from the first.",
    });
  return html`<table class="trn-table">
    <thead>
      <tr>
        <th>#</th>
        <th>Player</th>
        <th>Points</th>
        <th>Sessions</th>
        <th>Wins</th>
        <th>Tie-break</th>
      </tr>
    </thead>
    <tbody>
      ${rows.map(
        (r, i) => html`${
          i === cut
            ? html`<tr class="trn-cut">
                <td colspan="6">the cut: the top ${String(cut)} play the final</td>
              </tr>`
            : ""
        }<tr${r.is_finalist ? html` class="trn-table__finalist"` : ""}>
          <td>${String(r.rank)}${r.tied ? "=" : ""}</td>
          <td>${r.person.name}${r.is_finalist ? html` <span class="trn-tag">finalist</span>` : ""}</td>
          <td>${String(r.points)}</td>
          <td>${String(r.played)}</td>
          <td>${String(r.firsts)}</td>
          <td>${r.tied ? html`<span class="trn-drawn">drawn: crew decides</span>` : trend(r, before)}</td>
        </tr>`,
      )}
    </tbody>
  </table>`;
}

/** The tied players as places on the table ("Places 4 and 5 are tied on every rule, on the cut"). */
function tieCallout(t: TournamentRow, rows: StandingRow[], lead: boolean): Html | "" {
  const groups = new Map<number, number[]>();
  rows.forEach((r, i) => {
    if (r.tied && r.person.user_id !== null) groups.set(r.rank, [...(groups.get(r.rank) ?? []), i]);
  });
  if (groups.size === 0) return "";
  const cut = t.settings.final_size;
  const text = [...groups.values()].map((g) => {
    const places = g.map((i) => String(i + 1));
    const last = places.pop();
    const onCut = g.includes(cut - 1) && g.includes(cut);
    return `Places ${places.join(", ")}${places.length === 0 ? "" : " and "}${last ?? ""} are tied on every rule${onCut ? ", on the cut" : ""}`;
  });
  const tied = rows.filter((r) => r.tied && r.person.user_id !== null);
  return html`<section class="trn-callout" aria-label="Tied">
    ${text.map((x) => html`<p class="trn-callout__title">${x}</p>`)}
    <p class="trn-hint">The rules say a tie-break game decides; record its winner here.</p>
    ${
      !lead
        ? ""
        : html`<details class="trn-disclose">
            <summary>Record the tie-break</summary>
            ${form(
              "crew/tie-break",
              html`<input type="hidden" name="tournament_id" value="${t.id}" />
                <p class="trn-hint">Each player's place in the tie-break game, best first.</p>
                ${tied.map((r) => html`<label class="trn-check">${r.person.name} <input class="canccu-input trn-place-input" type="number" min="1" name="tb_${r.person.user_id ?? ""}" aria-label="${r.person.name}'s place in the tie-break game" /></label>`)}
                ${button({ label: "Record the tie-break", variant: "secondary" })}`,
            )}
          </details>`
    }
  </section>`;
}

function finalCard(
  t: TournamentRow,
  standings: StandingRow[],
  proposed: { user_id: string }[],
  confirmed: PlayerCard[],
): Html {
  return html`<div class="canccu-card">
    <h2 class="canccu-card__title">The final: ${String(t.settings.final_size)} finalists</h2>
    ${
      confirmed.length > 0
        ? html`<div class="canccu-grid canccu-grid--small" aria-label="The finalists">
              ${confirmed.map((p, i) => playerCardView(p, null, { index: i }))}
            </div>
            <p class="trn-hint">A later result keeps them until you confirm again.</p>`
        : html`<p class="trn-hint">Not confirmed yet.</p>`
    }
    <details class="trn-disclose">
      <summary>Choose the finalists by hand</summary>
      ${form(
        "crew/finalists",
        html`<input type="hidden" name="tournament_id" value="${t.id}" />
          <fieldset class="canccu-field">
            <legend class="canccu-field__label">The standings propose</legend>
            ${standings.map(
              (r) =>
                html`<label class="trn-check"
                  ><input
                    type="checkbox"
                    name="user_ids"
                    value="${r.person.user_id ?? ""}"
                    ${proposed.some((p) => p.user_id === r.person.user_id) ? html` checked` : ""}
                  />
                  ${String(r.rank)}. ${r.person.name} · ${String(r.points)}</label
                >`,
            )}
          </fieldset>
          ${button({ label: "Confirm these finalists", variant: "secondary" })}`,
      )}
    </details>
  </div>`;
}

/** The champions' photos as tiles: a photo, or "+ Add"; a chosen file is sent at once. */
function photoTiles(t: TournamentRow, photos: { slot: string; url: string }[]): Html {
  return html`<div class="canccu-card">
    <h2 class="canccu-card__title">Photos</h2>
    <p class="trn-hint">
      Shown on the winner card and the champions page, taken by the crew. Any time, during scoring
      or afterwards. <a href="${PREFIX}champions?t=${t.id}">See the champions page</a>.
    </p>
    <div class="trn-tiles">
      ${SLOTS.map(([slot, label]) => {
        const p = photos.find((x) => x.slot === slot);
        return html`<form
          method="post"
          action="${PREFIX}crew/photos/${slot}?t=${t.id}"
          enctype="multipart/form-data"
          class="trn-tile${slot === "moment" ? "" : " trn-tile--portrait"}"
          data-autosubmit
        >
          ${formKey()}<label class="trn-tile__pick"
            ><input
              class="trn-tile__file"
              type="file"
              name="photo"
              accept="image/jpeg,image/png,image/webp"
              required
              aria-label="${label}: choose a photo"
            />
            ${p === undefined ? html`<span class="trn-tile__add">+ Add</span>` : html`<img class="trn-tile__img" src="${p.url}" alt="${label}" />`}
            <span class="trn-tile__label">${label}</span></label
          >
          <button class="canccu-button canccu-button--secondary" type="submit" data-js-hide>
            Save the photo
          </button>
        </form>`;
      })}
    </div>
  </div>`;
}

const csvCell = (v: string | number): string => {
  // A cell that starts with = + - @ would be a formula in a spreadsheet: a name is text.
  const text = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function standingsPages(app: FastifyInstance, deps: AppDeps): void {
  void app.register(multipart, { limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 4 } });

  const trends = (t: TournamentRow): Promise<Map<string, number>> =>
    deps.db.tenant(async (c) => {
      const earlier = await standingsOf(c, t.id, { withoutLast: true });
      return new Map(
        earlier.flatMap((r) =>
          r.person.user_id === null ? [] : [[r.person.user_id, r.rank] as const],
        ),
      );
    });

  app.get<P>("/crew/standings", async (request, reply) => {
    const c = await crewCtx(deps, request);
    const { all, t } = await chosen(deps, request);
    if (t === undefined)
      return crewPage(request, reply, deps, c, {
        title: "Standings and final",
        tab: "standings",
        description: "The standings, the finalists and the champions' photos.",
        body: emptyState({
          icon: "flag",
          title: "No tournament yet",
          text: "The first session makes the tournament.",
        }),
      });
    const standings = must(
      await viaApi(app, request, "GET", `/api/tournament/tournaments/${t.id}/standings`),
    ).standings as StandingRow[];
    const lead = isLead(c);
    const finals = lead
      ? must(await viaApi(app, request, "GET", `/api/tournament/tournaments/${t.id}/finalists`))
      : null;
    const proposed = (finals?.proposed ?? []) as { user_id: string; name: string }[];
    const confirmed = await deps.db.tenant((c) =>
      playerCards(c, t.id, (finals?.confirmed ?? []) as { user_id: string | null; name: string }[]),
    );
    const photos = (must(
      await viaApi(app, request, "GET", `/api/tournament/tournaments/${t.id}/champions`),
    ).photos ?? []) as { slot: string; url: string }[];
    const finalists = Math.min(t.settings.final_size, standings.length);
    const played = new Set(standings.map((r) => r.played));
    return crewPage(request, reply, deps, c, {
      title: "Standings and final",
      tab: "standings",
      wide: true,
      description: `${t.name}: points, then first places, then sessions played, then a tie-break game.`,
      actions: html`${
          lead && proposed.length > 0
            ? form(
                "crew/finalists",
                html`<input
                    type="hidden"
                    name="tournament_id"
                    value="${t.id}"
                  />${proposed.map((p) => html`<input type="hidden" name="user_ids" value="${p.user_id}" />`)}${button({ label: `Confirm the ${String(finalists)} finalists`, variant: "primary" })}`,
                "trn-press",
              )
            : ""
        }<a
          class="canccu-button canccu-button--secondary"
          href="${PREFIX}crew/standings.csv?t=${t.id}"
          >Export CSV</a
        >${press(`crew/standings/show?t=${t.id}`, "Show on the screens")}`,
      body: html`${switcher(all, t, "crew/standings")}
        <p class="trn-summary">
          ${String(standings.length)} ${standings.length === 1 ? "player" : "players"} with
          points${played.size === 0 ? "" : ` · up to ${String(Math.max(...played))} sessions played`}
        </p>
        <div class="canccu-card">
          ${table(standings, t.settings.final_size < standings.length ? t.settings.final_size : -1, standings.length === 0 ? new Map<string, number>() : await trends(t))}
        </div>
        ${tieCallout(t, standings, lead)}
        <p class="trn-hint">
          Points are the placing's points plus awards. The cut is a setting, confirmed by the lead
          and never locked by itself.
        </p>
        ${lead ? finalCard(t, standings, proposed, confirmed) : ""}
        <div class="canccu-band">${photoTiles(t, photos)}</div>`,
    });
  });

  app.get<P>("/crew/standings.csv", async (request, reply) => {
    await crewCtx(deps, request);
    const { t } = await chosen(deps, request);
    if (t === undefined)
      throw new KitError("No tournament yet.", { status: 404, code: "not_found" });
    const rows = must(
      await viaApi(app, request, "GET", `/api/tournament/tournaments/${t.id}/standings`),
    ).standings as StandingRow[];
    const csv = [
      ["Place", "Player", "Points", "Sessions", "Wins"].join(","),
      ...rows.map((r) =>
        [r.rank, r.person.name, r.points, r.played, r.firsts].map(csvCell).join(","),
      ),
    ].join("\r\n");
    return reply
      .type("text/csv; charset=utf-8")
      .header("content-disposition", 'attachment; filename="standings.csv"')
      .header("cache-control", "no-store")
      .send(`${csv}\r\n`);
  });

  // The screens follow the standings by `tournament.leaderboard.changed`: sending it again shows them.
  app.post<P>("/crew/standings/show", async (request, reply) => {
    checkWritable(request);
    await crewCtx(deps, request);
    const { t } = await chosen(deps, request);
    if (t === undefined)
      throw new KitError("No tournament yet.", { status: 404, code: "not_found" });
    await deps.db.tenant((c) => leaderboardChanged(deps, c, t.id));
    await deps.outbox.flush();
    return back(reply, `crew/standings?t=${t.id}`, undefined, "The standings are on the screens.");
  });

  app.post("/crew/finalists", async (request, reply) => {
    await crewCtx(deps, request);
    const t = formText(request, "tournament_id") ?? "";
    const raw = (request.body as Record<string, unknown>).user_ids;
    const ids = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).filter(
      (x): x is string => typeof x === "string" && x !== "",
    );
    const a = await viaApi(app, request, "PUT", `/api/tournament/tournaments/${t}/finalists`, {
      user_ids: ids,
    });
    return back(reply, `crew/standings?t=${t}`, a, "The finalists are confirmed.");
  });
  app.post("/crew/tie-break", async (request, reply) => {
    await crewCtx(deps, request);
    const t = formText(request, "tournament_id") ?? "";
    // Each tied player's place in the game, best first; a place left empty leaves them tied.
    const ids = Object.entries(request.body as Record<string, unknown>)
      .filter(([k, v]) => k.startsWith("tb_") && typeof v === "string" && v !== "")
      .map(([k, v]) => [k.slice(3), Number(v)] as const)
      .sort((x, y) => x[1] - y[1])
      .map(([id]) => id);
    const a = await viaApi(app, request, "PUT", `/api/tournament/tournaments/${t}/tie-break`, {
      user_ids: ids,
    });
    return back(reply, `crew/standings?t=${t}`, a, "The order is saved.");
  });

  // A photo from a page's file field, sent on to the API as its body.
  app.post<P>("/crew/photos/:slot", async (request: FastifyRequest<P>, reply) => {
    await crewCtx(deps, request);
    const t = request.query.t ?? "";
    let key = "";
    let file: { bytes: Buffer; type: string } | null = null;
    for await (const part of request.parts()) {
      if (part.type === "file") file = { bytes: await part.toBuffer(), type: part.mimetype };
      else if (part.fieldname === "idempotency_key") key = String(part.value);
    }
    if (file === null)
      throw new KitError("Choose a photo first.", { status: 400, code: "invalid_request" });
    const res = await app.inject({
      method: "PUT",
      url: `/api/tournament/tournaments/${t}/photos/${request.params.slot}`,
      headers: {
        host: request.headers.host ?? "",
        cookie: request.headers.cookie ?? "",
        "content-type": file.type,
        "idempotency-key": key,
        ...(request.headers["x-forwarded-for"] === undefined
          ? {}
          : { "x-forwarded-for": request.headers["x-forwarded-for"] }),
      },
      payload: file.bytes,
    });
    const body =
      res.headers["content-type"]?.toString().startsWith("application/json") === true
        ? (JSON.parse(res.body) as Record<string, unknown>)
        : {};
    return back(
      reply,
      `crew/standings?t=${t}`,
      { status: res.statusCode, body },
      "The photo is on the champions page.",
    );
  });
}
