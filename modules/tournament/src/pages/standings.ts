/**
 * Standings and the final (mockup 08): the standings by D3's chain with names always shown (L13),
 * the tie-break order, the finalists the standings propose and the lead confirms (E5), and the
 * champions' photos (D9), added any time.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import multipart from "@fastify/multipart";
import { KitError } from "@canccu/kit";
import { button, emptyState, html } from "@canccu/ui";
import type { AppDeps } from "../http.js";
import { MAX_PHOTO_BYTES } from "../photos.js";
import type { StandingRow } from "../points.js";
import { chosen, switcher } from "./crew.js";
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
  viaApi,
} from "./kit.js";

type P = { Params: { slot: string }; Querystring: { t?: string } };
const SLOTS: [string, string][] = [
  ["winner", "The champion"],
  ["second", "Second"],
  ["third", "Third"],
  ["moment", "The moment"],
];

const table = (rows: StandingRow[]) =>
  rows.length === 0
    ? emptyState({
        icon: "flag",
        title: "No points yet",
        text: "Each finished session gives its players points; the standings fill in from the first.",
      })
    : html`<table class="trn-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Player</th>
            <th>Points</th>
            <th>Firsts</th>
            <th>Played</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(
            (r) =>
              html`<tr${r.is_finalist ? html` class="trn-table__finalist"` : ""}><td>${String(r.rank)}${r.tied ? "=" : ""}</td><td>${r.person.name}${r.is_finalist ? html` <span class="trn-tag">finalist</span>` : ""}</td><td>${String(r.points)}</td><td>${String(r.firsts)}</td><td>${String(r.played)}</td></tr>`,
          )}
        </tbody>
      </table>`;

export function standingsPages(app: FastifyInstance, deps: AppDeps): void {
  void app.register(multipart, { limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 4 } });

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
    const confirmed = (finals?.confirmed ?? []) as { name: string }[];
    const tied = standings.filter((r) => r.tied && r.person.user_id !== null);
    const finalCard = !lead
      ? ""
      : html`<div class="canccu-card">
            <h2 class="canccu-card__title">
              The final: ${String(t.settings.final_size)} finalists
            </h2>
            ${confirmed.length > 0 ? html`<p>Confirmed: ${confirmed.map((p) => p.name).join(", ")}. A later result keeps them until you confirm again.</p>` : html`<p class="trn-hint">Not confirmed yet.</p>`}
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
                ${button({ label: "Confirm the finalists" })}`,
            )}
          </div>
          <div class="canccu-card">
            <h2 class="canccu-card__title">Tie-break game</h2>
            <p class="trn-hint">
              D3's last step: when points, first places and sessions played all tie, the order a
              tie-break game decided.
            </p>
            ${form(
              "crew/tie-break",
              html`<input
                  type="hidden"
                  name="tournament_id"
                  value="${t.id}"
                />${tied.length === 0 ? html`<p class="trn-hint">Nobody is tied on the whole chain.</p>` : html`${tied.map((r) => html`<label class="trn-check">${r.person.name} <input class="canccu-input trn-place-input" type="number" min="1" name="tb_${r.person.user_id ?? ""}" aria-label="${r.person.name}'s place in the tie-break game" /></label>`)}${button({ label: "Save the order", variant: "secondary" })}`}`,
            )}
          </div>
          <div class="canccu-card">
            <h2 class="canccu-card__title">The champions' photos</h2>
            <p class="trn-hint">
              Any time, during scoring or afterwards.
              <a href="${PREFIX}champions?t=${t.id}">See the champions page</a>.
            </p>
            ${SLOTS.map(
              ([slot, label]) =>
                html`<form
                  method="post"
                  action="${PREFIX}crew/photos/${slot}?t=${t.id}"
                  enctype="multipart/form-data"
                  class="trn-form"
                >
                  ${formKey()}<label class="canccu-field"
                    ><span class="canccu-field__label">${label}</span
                    ><input
                      class="canccu-input"
                      type="file"
                      name="photo"
                      accept="image/jpeg,image/png,image/webp"
                      required /></label
                  >${button({ label: `Add ${label.toLowerCase()}`, variant: "secondary" })}
                </form>`,
            )}
          </div>`;
    return crewPage(request, reply, deps, c, {
      title: "Standings and final",
      tab: "standings",
      wide: true,
      description: `${t.name}: points, then first places, then sessions played, then a tie-break game. Names are always shown.`,
      body: html`${switcher(all, t, "crew/standings")}
        <div class="canccu-band">
          <div class="canccu-card">${table(standings)}</div>
          ${finalCard}
        </div>`,
    });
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
