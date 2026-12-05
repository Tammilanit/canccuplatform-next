/**
 * The settings page's forms (mockup 13): the tournament's rules as the sheet lists them: points per
 * placement as boxes, the lobby, the last call and the final's size, with the rules that are
 * fixed or per session said in words; another tournament; and the clone, picked from the series.
 */
import { button, field, html } from "@canccu/ui";
import type { Html } from "@canccu/ui";
import type { TournamentRow } from "../types.js";
import { CLOSE_BEFORE_MINUTES } from "../sessions.js";
import { form } from "./kit.js";

const box = (name: string, label: string, value: number) =>
  html`<label class="trn-box"
    ><span>${label}</span
    ><input
      class="canccu-input"
      type="number"
      min="0"
      max="1000"
      name="${name}"
      value="${String(value)}"
      required
  /></label>`;

const NAMES = ["Winner", "Runner-up", "Third", "Fourth"];
const row = (label: string, value: Html | string) =>
  html`<div class="trn-fact">
    <dt>${label}</dt>
    <dd>${value}</dd>
  </div>`;

export function settingsForm(t: TournamentRow): Html {
  const s = t.settings;
  const awards = s.award_types.map((a) => `${a.name} ${String(a.points)}`).join(" · ");
  return html`<div class="canccu-card">
    <h2 class="canccu-card__title">${t.name}</h2>
    ${form(
      "crew/settings",
      html`<input type="hidden" name="tournament_id" value="${t.id}" />
        ${field({ name: "name", label: "Tournament name", value: t.name })}
        <p class="trn-sub">Points per placement</p>
        <div class="trn-boxes">
          ${s.points.ranks.map((p, i) => box(`rank_${String(i + 1)}`, NAMES[i] ?? `Place ${String(i + 1)}`, p))}
          ${box("rest", "Played", s.points.rest)}${box("no_show", "No-show", s.points.no_show)}
        </div>
        <p class="trn-hint">
          ${awards === "" ? "No awards yet." : `Awards: ${awards}`} (edited with scoring).
        </p>
        <p class="trn-sub">Times and the final</p>
        <div class="trn-boxes">
          ${box("lobby_minutes", "Lobby opens (min before)", s.lobby_minutes)}${box("last_call_minutes", "Last call (min before close)", s.last_call_minutes)}${box("final_size", "Finalists (top N)", s.final_size)}
        </div>
        <dl class="trn-facts">
          ${row("Registration closes", `${String(CLOSE_BEFORE_MINUTES)} min before the start, or as each session says`)}
          ${row("The final", `Top ${String(s.final_size)} of the standings, confirmed by the lead`)}
          ${row("Tie-break", "Points, first places, sessions played, then a game the crew records")}
          ${row("Names on the screens", "Display names, always shown")}
        </dl>
        <details class="trn-disclose">
          <summary>Why the points change</summary>
          ${field({ name: "reason", label: "Reason (needed once results are published)" })}
        </details>
        ${button({ label: "Save" })}`,
    )}
  </div>`;
}

export const newTournament = (): Html =>
  html`<div class="canccu-card">
    <h2 class="canccu-card__title">Another tournament</h2>
    <p class="trn-hint">Each has its own sessions and standings; a player may enter several.</p>
    ${form(
      "crew/tournaments",
      html`${field({ name: "name", label: "Name", required: true })}${button({ label: "Make it", variant: "secondary" })}`,
    )}
  </div>`;

/** The clone: an earlier event of the series that the lead runs, picked by its name. */
export const cloneForm = (events: { id: string; name: string }[]): Html =>
  html`<div class="canccu-card" id="clone">
    <h2 class="canccu-card__title">Copy from the last event</h2>
    <p class="trn-hint">
      Into an event with no tournament yet: the tournaments and sessions, shifted; never sign-ups or
      results.
    </p>
    ${
      events.length === 0
        ? html`<p class="trn-hint">There is no earlier event of this series that you run.</p>`
        : form(
            "crew/clone",
            html`${field({ name: "source_tenant_id", label: "Copy from", options: events.map((e) => ({ value: e.id, label: e.name })) })}${field({ name: "shift_days", label: "Shift by (days)", type: "number", value: 365 })}${button({ label: "Copy", variant: "secondary" })}`,
          )
    }
  </div>`;
