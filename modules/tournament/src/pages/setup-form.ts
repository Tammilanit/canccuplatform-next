/**
 * The session's form (mockup 05, part 2; plan-bracket-preview), grouped as the sheet shows it:
 * Game and art (with the instructions link), When, Format and players, Voice, Points and place.
 * The bracket preview sits inside the Format section, with "N signed up so far" at its top right.
 */
import type { FastifyRequest } from "fastify";
import { button, field, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { CatalogueGame } from "../games.js";
import type { PointsTable, SessionRow } from "../types.js";
import { segment, sizeBlock } from "./setup-format.js";
import type { Preview } from "./setup-format.js";
import { form, formText } from "./kit.js";
import { screenFieldsIn } from "../screen-window.js";

/** A time for `datetime-local` in the event's zone, and back. */
export const local = (d: Date | null, zone: string): string =>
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
export function fromLocal(v: string | null, zone: string): string | null {
  if (v === null) return null;
  const guess = new Date(`${v}:00Z`);
  // The zone's offset at that moment, read back from the same formatter.
  const shown = new Date(`${local(guess, zone)}:00Z`);
  return new Date(guess.getTime() - (shown.getTime() - guess.getTime())).toISOString();
}

const opt = (v: string, label: string) => ({ value: v, label });
const dt = (name: string, label: string, value: string, required = false) =>
  html`<label class="lanstage-field"
    ><span class="lanstage-field__label">${label}</span
    ><input
      class="lanstage-input"
      type="datetime-local"
      name="${name}"
      ${required ? html`required` : ""}
      value="${value}"
  /></label>`;

export interface FormInput {
  action: string;
  s: SessionRow | null;
  zone: string;
  tournament: string | undefined;
  catalogue: CatalogueGame[];
  preview: Preview | null;
  points: PointsTable;
  lobbyMinutes: number;
  places: string[];
}

const pointsLine = (p: PointsTable) => `${[...p.ranks, p.rest].join(" · ")} · ${String(p.no_show)}`;

function gameSection(i: FormInput): Html {
  const s = i.s;
  const art = s?.game_art_url ?? null;
  return html`<fieldset class="trn-sect">
    <legend class="trn-sect__title">Game and art</legend>
    ${i.catalogue.length === 0 && s?.game_id ? html`<input type="hidden" name="game_id" value="${s.game_id}" />` : ""}
    ${i.catalogue.length === 0 ? "" : field({ name: "game_id", label: "Game", value: s?.game_id ?? "", options: [opt("", "Not in the catalogue: type its name"), ...i.catalogue.map((g) => opt(g.id, g.name))] })}
    ${field({ name: "game_name", label: "Game name", value: s?.game_name ?? "", hint: "Only for a game the catalogue lacks." })}
    ${field({ name: "label", label: "Label", value: s?.label ?? "", hint: "Added to the game's name: 5v5, Final, Day 2." })}
    <div class="trn-art">
      ${art === null ? "" : html`<img class="trn-art__img" src="${art}" alt="" />`}
      <span class="trn-art__none" ${art === null ? "" : html` hidden`} aria-hidden="true">art</span>
      <div>
        <p>
          <b data-art-label="${art === null ? "" : "Art found"}"
            >${art === null ? "No art yet" : "Art found"}</b
          >
        </p>
        <p class="trn-hint">
          Found from the game's name: the catalogue, then a Steam search; or paste a link.
        </p>
        <details class="trn-disclose">
          <summary>Replace…</summary>
          ${field({ name: "art", label: "Steam store link or an https image", value: "" })}
        </details>
      </div>
    </div>
    ${field({ name: "instructions_url", label: "Instructions page (optional)", type: "url", pattern: HTTPS_LINK, value: s?.instructions_url ?? "", hint: "Rules, how to join the game. An https link." })}
    ${field({ name: "how_to_join", label: "How to join, one line (optional)", value: (s === null ? null : screenFieldsIn(s).how_to_join) ?? "", hint: "The hall screen's match called shows it, e.g. Open the game, then Custom game." })}
    ${field({ name: "heat_minutes", label: "Planned heat length in minutes (optional)", type: "number", value: (s === null ? null : screenFieldsIn(s).heat_minutes) ?? "", hint: "The hall screen shows when the heat ends." })}
  </fieldset>`;
}

/** The scheme in any case: the API's `new URL` takes "HTTPS://…" and stores it normalised. */
const HTTPS_LINK = "[Hh][Tt][Tt][Pp][Ss]://.+";

function whenSection(i: FormInput): Html {
  const s = i.s;
  return html`<fieldset class="trn-sect">
    <legend class="trn-sect__title">When</legend>
    ${dt("starts_at", "Starts", local(s?.starts_at ?? null, i.zone), true)}
    ${dt("ends_at", "Ends (optional)", local(s?.ends_at ?? null, i.zone))}
    ${dt("registration_closes_at", "Sign-up closes", local(s?.registration_closes_at ?? null, i.zone))}
    <p class="trn-hint">
      The lobby opens ${String(i.lobbyMinutes)} min before the start. Everything else runs by itself
      on this schedule.
    </p>
  </fieldset>`;
}

function formatSection(i: FormInput): Html {
  const s = i.s;
  const st = s?.settings;
  const best = (name: string, current: number | undefined) =>
    segment(
      name,
      [
        ["1", "1"],
        ["3", "3"],
        ["5", "5"],
      ],
      String(current ?? 1),
    );
  return html`<fieldset class="trn-sect">
    <legend class="trn-sect__title">Format and players</legend>
    <p class="trn-signed"><b>${String(i.preview?.players ?? 0)}</b> signed up so far</p>
    <p class="trn-sub">Mode</p>
    ${segment(
      "mode",
      [
        ["one_match", "One match"],
        ["team_best_of_n", "Teams, best of N"],
        ["solo_rounds", "Solo over several rounds"],
      ],
      s?.mode ?? "one_match",
    )}
    ${sizeBlock(st?.team_size ?? 1, st === undefined ? null : st.template, i.preview, s?.mode)}
    <p class="trn-sub">Match length</p>
    <div class="trn-slider">
      <input
        class="trn-range"
        type="range"
        name="match_minutes"
        min="5"
        max="120"
        step="5"
        value="${String(st?.match_minutes ?? 20)}"
        aria-label="Match length in minutes"
        data-out="trn-len"
      />
      <output id="trn-len" for="match_minutes">${String(st?.match_minutes ?? 20)} min</output>
    </div>
    <div data-for="team_best_of_n">
      <p class="trn-sub">Each match, best of</p>
      ${best("best_of", st?.best_of)}
      <p class="trn-sub">The final, best of</p>
      ${best("final_best_of", st?.final_best_of)}
    </div>
    <div class="lanstage-cluster" data-for="team_best_of_n">
      ${field({ name: "third_place", label: "Third-place match", type: "checkbox", value: st?.third_place ?? false })}
      ${field({ name: "reset_final", label: "A second final if the losers' side wins", type: "checkbox", value: st?.reset_final ?? false })}
    </div>
    <div data-for="solo_rounds">
      ${field({ name: "rounds", label: "Rounds", type: "number", value: st?.rounds ?? 3 })}
    </div>
    ${field({ name: "places", label: "Places (empty: no limit)", type: "number", value: s?.places ?? "", hint: "When full, the session says Full." })}
    ${s === null ? field({ name: "is_final", label: "This is the grand final (solo, no bracket)", type: "checkbox", value: false }) : ""}
  </fieldset>`;
}

export function sessionForm(i: FormInput): Html {
  const s = i.s;
  const known = [...new Set([...(s?.place == null ? [] : [s.place]), ...i.places])];
  return form(
    i.action,
    html`${i.tournament === undefined ? "" : html`<input type="hidden" name="tournament_id" value="${i.tournament}" />`}
      ${gameSection(i)}${whenSection(i)}${formatSection(i)}
      <fieldset class="trn-sect">
        <legend class="trn-sect__title">Voice</legend>
        <p>Voice channels: <b>Lobby and team channels · made automatically</b></p>
        <p class="trn-hint">
          The lobby opens ${String(i.lobbyMinutes)} min before; team channels when the teams are
          announced.
        </p>
      </fieldset>
      <fieldset class="trn-sect">
        <legend class="trn-sect__title">Points and place</legend>
        <p>Points: <b>Event table: ${pointsLine(i.points)}</b></p>
        <p class="trn-hint">1st, 2nd … the rest who played, no-show. Change it in Settings.</p>
        ${field({ name: "where", label: "Where", value: s?.place ?? "", options: [opt("", "No place set"), ...known.map((p) => opt(p, p))] })}
        ${field({ name: "where_new", label: "Or a new place", value: "" })}
      </fieldset>
      <div class="lanstage-cluster">
        ${button({ label: s === null ? "Add the session" : "Save" })}${s === null ? html`<a class="lanstage-button lanstage-button--ghost" href="/tournament/crew">Cancel</a>` : ""}
      </div>
      ${s === null ? html`<p class="trn-hint">Adding a session puts it on the run of show and schedules its steps: nobody has to start them.</p>` : ""}`,
  );
}

/** The form's fields as the API's body. */
export function sessionBody(
  request: FastifyRequest,
  zone: string,
  isNew: boolean,
): Record<string, unknown> {
  const t = (k: string) => formText(request, k);
  const n = (k: string) => (t(k) === null ? undefined : Number(t(k)));
  const on = (k: string) => t(k) !== null && t(k) !== "false";
  const closes = fromLocal(t("registration_closes_at"), zone);
  // Each team size has its own format radios; the chosen size's are the form's.
  const solo = t("mode") === "solo_rounds";
  const picked = solo ? null : (t(`template_${t("team_size") ?? "1"}`) ?? t("template"));
  const template = picked === null || picked === "none" ? null : picked;
  const where = t("where_new") ?? t("where");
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
    team_size: solo ? 1 : (n("team_size") ?? 1),
    template,
    ...(t("mode") === "one_match"
      ? {}
      : { best_of: n("best_of") ?? 1, final_best_of: n("final_best_of") ?? 1 }),
    third_place: on("third_place"),
    reset_final: on("reset_final"),
    match_minutes: n("match_minutes") ?? 20,
    ...(t("mode") === "solo_rounds" ? { rounds: n("rounds") ?? 3 } : {}),
    // Empty clears it. The show preset is not on the form (nothing reads it yet, #1064): sending
    // none leaves the stored one as it is.
    instructions_url: t("instructions_url"),
    how_to_join: t("how_to_join"),
    heat_minutes: n("heat_minutes") ?? null,
    ...(isNew ? { is_final: on("is_final") } : {}),
    ...(isNew ? {} : { where }),
  };
}
