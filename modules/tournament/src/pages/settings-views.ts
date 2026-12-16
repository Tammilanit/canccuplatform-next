/**
 * The settings page's forms (mockup 13): the tournament's rules as the sheet lists them: points per
 * placement as boxes, the lobby, the last call and the final's size, with the rules that are
 * fixed or per session said in words; another tournament; and the clone, picked from the series.
 */
import { button, field, html } from "@canccu/ui";
import type { Html } from "@canccu/ui";
import type { TournamentRow, TournamentSettings } from "../types.js";
import { DEFAULT_TIMINGS } from "../store.js";
import { CLOSE_BEFORE_MINUTES } from "../sessions.js";
import { form } from "./kit.js";

const box = (name: string, label: string, value: number, min = 0, max = 1000, unit = "") =>
  html`<label class="trn-box"
    ><span>${label}</span
    ><input
      class="canccu-input"
      type="number"
      min="${String(min)}"
      max="${String(max)}"
      name="${name}"
      value="${String(value)}"
      required
    />${unit === "" ? "" : html`<small class="trn-unit">${unit}</small>`}</label
  >`;

const NAMES = ["Winner", "Runner-up", "Third", "Fourth"];
const row = (label: string, value: Html | string) =>
  html`<div class="trn-fact">
    <dt>${label}</dt>
    <dd>${value}</dd>
  </div>`;

/**
 * The timing strip under the final's timings (r5-08b; the shared look of packages/ui's strip): the intro before the final, the final, its
 * result, and the champion's full screen lit; how often the intro deals its cards.
 */
function strip(s: TournamentSettings, champion: number, intro: number, card: number): Html {
  const n = s.final_size;
  const part = (text: string, full = false) =>
    html`<span class="canccu-strip__part${full ? " canccu-strip__part--full" : ""}">${text}</span>`;
  const deals = intro > 0 ? Math.floor((intro * 60) / (n * card)) : 0;
  return html`<div class="canccu-strip" aria-hidden="true">
      ${intro > 0 ? part(`intro: the ${String(n)} finalists' cards in turn, ${String(card)} s each`) : ""}${part("the final")}${part("result")}${part(`Champion, full screen · ${String(champion)} min`, true)}
    </div>
    ${deals > 0 ? html`<p class="trn-hint">With ${String(n)} finalists one round of cards takes ${String(n * card)} s, so the intro plays them ${String(deals)} times.</p>` : ""}`; // prettier-ignore
}

/** The final's timings on the hall screens (#1184, frame r5-08b), with the defaults' story. */
function bigMoments(s: TournamentSettings): Html {
  const champion = s.champion_minutes ?? DEFAULT_TIMINGS.champion_minutes;
  const intro = s.finalist_intro_minutes ?? DEFAULT_TIMINGS.finalist_intro_minutes;
  const card = s.finalist_card_seconds ?? DEFAULT_TIMINGS.finalist_card_seconds;
  return html`<p class="trn-sub">Big moments on the screens</p>
    <div class="trn-boxes">
      ${box("champion_minutes", "Champion holds", champion, 1, 60, "min")}${box("finalist_intro_minutes", "Finalist intro starts", intro, 0, 60, "min before the final")}${box("finalist_card_seconds", "Each finalist's card", card, 5, 60, "s")}
    </div>
    ${strip(s, champion, intro, card)}
    <p class="trn-hint">
      Champion 1 to 60 min · intro 0 to 60 min (0: no intro) · a card 5 to 60 s. Confetti and
      fireworks run for the champion's whole hold.
    </p>`;
}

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
        ${bigMoments(s)}
        <dl class="trn-facts">
          ${row("Registration closes", `${String(CLOSE_BEFORE_MINUTES)} min before the start, or as each session says`)}
          ${row("The final", `Top ${String(s.final_size)} of the standings, confirmed by the lead`)}
          ${row("Tie-break", "Points, first places, sessions played, then a game the crew records")}
          ${row("Names on the screens", "Display names, always shown")}
        </dl>
        <details class="trn-disclose">
          <summary>Why the points change</summary>
          ${field({ name: "reason", label: "Reason (needed for every change of points)" })}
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
