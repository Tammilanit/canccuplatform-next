/**
 * The settings page's forms (mockup 13, grouped as frame r5-08b, #1230): one wide card for the
 * tournament's own settings, each group's boxes on one row (points per placement; a session's times
 * on the screens, #1222; the race to the final; the big moments), then the rules that are fixed or per session
 * said in words as their own block after Save; another tournament and the clone, picked from the
 * series, together in one card.
 */
import { button, field, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { TournamentRow, TournamentSettings } from "../types.js";
import { CLOSE_BEFORE_MINUTES } from "../sessions.js";
import { TIMINGS, timingOf } from "../timings.js";
import type { Timing } from "../timings.js";
import { form } from "./kit.js";

// The unit sits beside its box (r5-08b), so a group's boxes keep one row's height.
const box = (name: string, label: string, value: number, min = 0, max = 1000, unit = "") =>
  html`<label class="trn-box"
    ><span>${label}</span
    ><span class="trn-box__field"
      ><input
        class="lanstage-input"
        type="number"
        min="${String(min)}"
        max="${String(max)}"
        name="${name}"
        value="${String(value)}"
        required
      />${unit === "" ? "" : html`<small class="trn-unit">${unit}</small>`}</span
    ></label
  >`;

/** A time's box, with its range from timings.ts and the saved value or its default. */
const timeBox = (s: TournamentSettings, k: Timing, label: string, unit: string) =>
  box(k, label, timingOf(s, k), TIMINGS[k].min, TIMINGS[k].max, unit);

const part = (text: string, full = false) =>
  html`<span class="lanstage-strip__part${full ? " lanstage-strip__part--full" : ""}"
    >${text}</span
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
  const deals = intro > 0 ? Math.floor((intro * 60) / (n * card)) : 0;
  return html`<div class="lanstage-strip" aria-hidden="true">
      ${intro > 0 ? part(`intro: the ${String(n)} finalists' cards in turn, ${String(card)} s each`) : ""}${part("the final")}${part("result")}${part(`Champion, full screen · ${String(champion)} min`, true)}
    </div>
    ${deals > 0 ? html`<p class="trn-hint">With ${String(n)} finalists one round of cards takes ${String(n * card)} s, so the intro plays them ${String(deals)} times.</p>` : ""}`; // prettier-ignore
}

/**
 * A session's times on the hall screens (#1222), in the order the hall sees them, with the strip
 * of the same look as the final's: the last call, the lobby, the session, its results lit.
 */
function sessionTimes(s: TournamentSettings): Html {
  const [call, lobby, hold, reveal] = (
    ["last_call_minutes", "lobby_minutes", "lobby_hold_minutes", "reveal_minutes"] as const
  ).map((k) => String(timingOf(s, k)));
  return html`<p class="trn-sub">A session on the screens</p>
    <div class="trn-boxes">
      ${timeBox(s, "last_call_minutes", "Last call", "min before sign-up closes")}${timeBox(s, "lobby_minutes", "Lobby opens", "min before the start")}${timeBox(s, "lobby_hold_minutes", "Lobby holds", "min after the start")}${timeBox(s, "reveal_minutes", "Results hold", "min")}
    </div>
    <div class="lanstage-strip" aria-hidden="true">
      ${part(`last call · ${call} min before sign-up closes`)}${part(`lobby · ${lobby} min before to ${hold} min after the start`)}${part("the session")}${part(`results · ${reveal} min`, true)}
    </div>
    <p class="trn-hint">
      Last call 0 to 240 min · lobby 0 to 120 min before, held 0 to 60 min after the start while
      the teams are not made · results 1 to 30 min. Lobby holds and Results hold: each holds the
      screens even if the next session starts sooner.
    </p>`; // prettier-ignore
}

/** The race to the final between sessions (#1222) beside the final's size. */
const raceGroup = (s: TournamentSettings): Html =>
  html`<p class="trn-sub">The race to the final</p>
    <div class="trn-boxes">
      ${box("final_size", "Finalists (top N)", s.final_size)}${timeBox(s, "race_minutes", "Race to the final", "min around each session")}
    </div>
    <p class="trn-hint">
      The standings and the cut play this close before and after each session while the final is
      ahead: 0 to 360 min (0: no race).
    </p>`;

/** The final's timings on the hall screens (#1184, frame r5-08b), with the defaults' story. */
function bigMoments(s: TournamentSettings): Html {
  const champion = timingOf(s, "champion_minutes");
  const intro = timingOf(s, "finalist_intro_minutes");
  const card = timingOf(s, "finalist_card_seconds");
  return html`<p class="trn-sub">Big moments on the screens</p>
    <div class="trn-boxes">
      ${timeBox(s, "champion_minutes", "Champion holds", "min")}${timeBox(s, "finalist_intro_minutes", "Finalist intro starts", "min before the final")}${timeBox(s, "finalist_card_seconds", "Each finalist's card", "s")}
    </div>
    ${strip(s, champion, intro, card)}
    <p class="trn-hint">
      Champion 1 to 60 min · intro 0 to 60 min (0: no intro) · a card 5 to 60 s. Confetti and
      fireworks run for the champion's whole hold.
    </p>`;
}

/** The rules the form does not set, read only, as their own block after Save. */
const rules = (s: TournamentSettings): Html =>
  html`<section class="trn-rules" aria-label="Fixed rules">
    <p class="trn-sub">Fixed rules</p>
    <dl class="trn-facts">
      ${row("Registration closes", `${String(CLOSE_BEFORE_MINUTES)} min before the start, or as each session says`)}
      ${row("The final", `Top ${String(s.final_size)} of the standings, confirmed by the lead`)}
      ${row("Tie-break", "Points, first places, sessions played, then a game the crew records")}
      ${row("Names on the screens", "Display names, always shown")}
    </dl>
  </section>`;

// Awards have no form of their own: the crew gives one while scoring (scoring-views.ts, awardForm).
const GIVEN = "the crew gives them with the ⭐ on a player's row when scoring a session.";

export function settingsForm(t: TournamentRow): Html {
  const s = t.settings;
  const awards = s.award_types.map((a) => `${a.name} ${String(a.points)}`).join(" · ");
  return html`<div class="lanstage-card trn-settings">
    <h2 class="lanstage-card__title">${t.name}</h2>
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
          ${awards === "" ? `No awards yet: ${GIVEN}` : `Awards: ${awards}; ${GIVEN}`}
        </p>
        ${sessionTimes(s)}${raceGroup(s)}${bigMoments(s)}
        <details class="trn-disclose">
          <summary>Why the points change</summary>
          ${field({ name: "reason", label: "Reason (needed for every change of points)" })}
        </details>
        ${button({ label: "Save" })}`,
    )}
    ${rules(s)}
  </div>`;
}

const cloneForm = (events: { id: string; name: string }[]): Html =>
  html`<section class="trn-clone" id="clone">
    <h3 class="trn-sub">Copy from the last event</h3>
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
  </section>`;

/**
 * Another tournament, and the clone: an earlier event of the series that the lead runs, picked by
 * its name. One card, as both make tournaments the page did not have.
 */
export const moreTournaments = (events: { id: string; name: string }[]): Html =>
  html`<div class="lanstage-card trn-more">
    <h2 class="lanstage-card__title">Another tournament</h2>
    <p class="trn-hint">Each has its own sessions and standings; a player may enter several.</p>
    ${form(
      "crew/tournaments",
      html`${field({ name: "name", label: "Name", required: true })}${button({ label: "Make it", variant: "secondary" })}`,
    )}
    ${cloneForm(events)}
  </div>`;
