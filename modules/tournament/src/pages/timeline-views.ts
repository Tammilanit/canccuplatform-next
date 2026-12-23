/**
 * The game master's timeline for one session (design section 5, mockup plan-timeline): the
 * schedule's steps, then the run's. A done step has its check, who and when, and Undo or "Take
 * again"; only the current step has the primary button and the later ones are dimmed until their
 * turn; a bracket's matches sit side by side, each with its own steps. The same markup is the
 * phone's: CSS folds the done steps behind "N steps done · Show" and frames the current one as a
 * large NOW card. Pure: the page gives it the session and its run.
 */
import { button, html, icon, timeLabel } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { Loaded } from "../store.js";
import { timingOf } from "../timings.js";
import type { RunMatch, RunStep, RunView } from "../types.js";
import { isBracket, singleMatchId } from "../views.js";
import { PREFIX, form, press } from "./kit.js";

/**
 * Each step's name, what pressing it does (the mockup's words; shown under the step's "?") and the
 * one short line a pending row carries.
 */
export const STEP_TEXT: Record<string, [string, string, string]> = {
  move_to_lobby: [
    "Move to lobby",
    "Moves the signed-up people who are in voice into the lobby. Games run late: press it when they are free.",
    "Moves the signed-up people who are in voice",
  ],
  take_roster: [
    "Take the roster",
    "A snapshot of the lobby: who is in, who signed up but is not in voice, and who is there without signing up (possible).",
    "Who is in the lobby, who is missing",
  ],
  make_teams: [
    "Make the teams",
    "Random or balanced, keep-apart pairs held, leftovers placed by hand. Open the team maker.",
    "Random or balanced, keep-apart pairs held",
  ],
  announce: [
    "Announce the teams",
    "Teams on the screen, people moved to their team rooms, an urgent message to whoever is not in voice.",
    "Teams on the screen, people to their rooms",
  ],
  lock_and_start: [
    "Lock and start",
    "Locks the teams and the people, and takes the rooms' roster for scoring. After it: only Cancel, Delay or Restart.",
    "Locks the teams and the people",
  ],
  start_scoring: [
    "Start scoring",
    "The screen says the match is over and the scores are being settled.",
    "The screen says scores are being settled",
  ],
  score_ready: [
    "Score ready",
    "The reveal on the screen; the session's points and the standings update.",
    "The reveal; the standings update",
  ],
  start: ["Start", "The match starts on the screen.", "The match starts on the screen"],
};

/** The steps matches lets the game master take again (matches' REPEATABLE). */
const AGAIN = new Set(["move_to_lobby", "take_roster"]);

const at = (iso: string | null, zone: string) => (iso === null ? "" : timeLabel(iso, zone));

interface Row {
  number: number;
  /** The step to press now: the only one with the primary button. */
  current: boolean;
  zone: string;
  match?: string;
  locked: boolean;
  /** A step the run went past without it (or never needed): nothing to press. */
  skipped?: boolean;
  teamMaker?: string;
}

function stepAction(base: string, s: RunStep, title: string, o: Row, shown: string): Html | string {
  if (shown === "skipped" || s.state === "not_needed") return "";
  const fields: Record<string, string> = {
    op: o.match === undefined ? "step" : "match_step",
    step: s.step,
  };
  if (o.match !== undefined) fields.match = o.match;
  if (s.state === "done")
    return s.undoable && !o.locked
      ? press(base, "Undo", { fields: { op: "undo", step: s.step } })
      : AGAIN.has(s.step) && !o.locked && o.match === undefined
        ? press(base, "Take again", { fields })
        : "";
  if (o.current && o.teamMaker !== undefined)
    return html`<a class="lanstage-button lanstage-button--primary" href="${o.teamMaker}"
      >Open the team maker</a
    >`;
  // Dimmed until its turn: a later step is shown, not pressable.
  return press(base, o.teamMaker === undefined ? title : "Open the team maker", {
    variant: o.current ? "primary" : "secondary",
    fields,
    disabled: !o.current,
  });
}

export function stepRow(base: string, s: RunStep, o: Row): Html {
  const [title, does, brief] = STEP_TEXT[s.step] ?? [s.step, "", ""];
  const shown = o.skipped === true ? "skipped" : s.state;
  const who =
    shown === "skipped"
      ? "Skipped"
      : s.state === "done"
        ? `${s.taken_by?.name ?? "Done"} · ${at(s.taken_at, o.zone)}`
        : s.state === "not_needed"
          ? "Not needed in this mode"
          : brief;
  const later = !o.current && shown === "pending";
  return html`<li
    class="trn-step trn-step--${shown}${o.current ? " trn-step--now" : ""}${later ? " trn-step--later" : ""}"
  >
    <span class="trn-step__mark"
      >${s.state === "done" ? icon("check") : s.state === "not_needed" || shown === "skipped" ? "–" : String(o.number)}</span
    >
    <div class="trn-step__body">
      ${o.current ? html`<p class="trn-step__now">Now · step ${String(o.number)}</p>` : ""}
      <div class="trn-step__head">
        <p class="trn-step__title">${title}</p>
        ${
          does === ""
            ? ""
            : html`<details class="trn-step__more">
                <summary aria-label="What ${title} does">?</summary>
                <p class="trn-step__does">${does}</p>
              </details>`
        }
      </div>
      ${who === "" ? "" : html`<span class="trn-step__who">${who}</span>`}
    </div>
    <div class="trn-step__act">${stepAction(base, s, title, o, shown)}</div>
  </li>`;
}

/** The two schedule steps before the run's: sign-up and the lobby. */
function scheduleRows(l: Loaded, zone: string, base: string): Html {
  const s = l.s;
  const count = `${String(l.registrations.length)} signed up`;
  const closes = new Date(s.registration_reopened_until ?? s.registration_closes_at).toISOString();
  const open = s.status === "registration_open";
  const signup =
    s.status === "scheduled"
      ? `By the schedule · opens at ${at(new Date(s.registration_opens_at ?? s.created_at).toISOString(), zone)} · ${count}`
      : open
        ? `By the schedule · open until ${at(closes, zone)} · ${count}`
        : `By the schedule · closed · ${count}`;
  const locked = s.status === "running" || s.status === "finished" || s.status === "cancelled";
  const lobbyAt = new Date(
    new Date(s.starts_at).getTime() - timingOf(l.t.settings, "lobby_minutes") * 60_000,
  ).toISOString();
  const lobbySkipped = locked && s.lobby_opened_at === null;
  return html`<li class="trn-step trn-step--${open ? "pending" : "done"}">
      <span class="trn-step__mark">${open ? "1" : icon("check")}</span>
      <div class="trn-step__body">
        <p class="trn-step__title">Sign-up</p>
        <span class="trn-step__who">${signup}</span>
      </div>
      <div class="trn-step__act">
        ${locked ? "" : open ? press(`${base}/close`, "Close now") : press(`${base}/reopen`, "Reopen…", { fields: { minutes: "15" } })}
      </div>
    </li>
    <li
      class="trn-step trn-step--${lobbySkipped ? "skipped" : s.lobby_opened_at === null ? "pending" : "done"}${s.lobby_opened_at === null && !lobbySkipped ? " trn-step--later" : ""}"
    >
      <span class="trn-step__mark"
        >${lobbySkipped ? "–" : s.lobby_opened_at === null ? "2" : icon("check")}</span
      >
      <div class="trn-step__body">
        <p class="trn-step__title">Lobby opens</p>
        <span class="trn-step__who"
          >${lobbySkipped ? "Skipped: the session went on without it" : s.lobby_opened_at === null ? `By the schedule at ${at(lobbyAt, zone)}` : `By the schedule · opened at ${at(new Date(s.lobby_opened_at).toISOString(), zone)}`}</span
        >
      </div>
      <div class="trn-step__act">
        ${s.lobby_opened_at === null && !locked ? press(base, "Open it now", { fields: { op: "lobby" } }) : ""}
      </div>
    </li>`;
}

/** The runner card of the page head: who runs the session, since when, and the one-tap take-over. */
export function runnerCard(
  base: string,
  runner: RunView["runner"],
  o: { me: string; zone: string; role: string; match?: string },
): Html {
  const fields: Record<string, string> = { op: o.match === undefined ? "run" : "match_run" };
  if (o.match !== undefined) fields.match = o.match;
  const what = o.match === undefined ? "this session" : "this match";
  if (runner === null)
    return html`<div class="trn-runner">
      <span class="trn-runner__avatar" aria-hidden="true">?</span>
      <span class="trn-runner__text"
        ><b>Nobody runs ${what} yet</b><small>you are ${o.role}</small></span
      >
      ${press(base, o.match === undefined ? "Run this session" : "Run this match", { variant: "primary", fields })}
    </div>`;
  const mine = runner.user_id === o.me;
  const since =
    runner.since === undefined || runner.since === null
      ? ""
      : `since ${at(runner.since, o.zone)} · `;
  return html`<div class="trn-runner${mine ? " trn-runner--mine" : ""}">
    <span class="trn-runner__avatar" aria-hidden="true"
      >${String.fromCodePoint(runner.name.codePointAt(0) ?? 63).toUpperCase()}</span
    >
    <span class="trn-runner__text"
      ><b>Run by ${mine ? "you" : runner.name}</b><small>${since}you are ${o.role}</small></span
    >${mine ? "" : press(base, "Take over", { fields: { ...fields, take_over: "true" } })}
  </div>`;
}

/** A bracket match: its sides and its own steps and runner. Its result form is a Scoring action. */
function matchCard(
  base: string,
  run: RunView,
  m: RunMatch,
  o: Row,
  me: string,
  scoreId: string,
): Html {
  const ended = m.state === "scored" || run.state === "done" || run.state === "cancelled";
  // The scoring page settles the match; after Score ready it shows the result and corrections.
  const score =
    m.state === "waiting" || run.state === "cancelled"
      ? ""
      : html`<a
          class="lanstage-button lanstage-button--${ended ? "secondary" : "primary"}"
          href="${PREFIX}${base}/score/${scoreId}"
          >${ended ? "The result" : "Open the scoring page"}</a
        >`;
  const pendingAt = ended ? -1 : m.steps.findIndex((s) => s.state === "pending");
  return html`<article class="lanstage-card trn-match trn-match--${m.state}">
    <h3 class="trn-match__title">${m.label}</h3>
    <p class="trn-match__sides">
      ${m.sides.map((s) => s.name).join(" vs ")}${m.winner === null ? "" : html` · winner <b>${m.sides.find((s) => s.side_id === m.winner)?.name ?? ""}</b>`}
    </p>
    ${ended ? "" : runnerCard(base, m.runner, { me, zone: o.zone, role: "crew", match: m.id })}
    <ol class="trn-steps trn-steps--small">
      ${m.steps.map((s, i) => stepRow(base, s, { number: i + 1, current: i === pendingAt, zone: o.zone, match: m.id, locked: true, skipped: ended && s.state === "pending" }))}
    </ol>
    ${score}
  </article>`;
}

/** A match's result form: a Scoring action, with the sides to place. */
export function resultForm(base: string, m: RunMatch): Html {
  const places = m.sides.map(
    (side, i) =>
      html`<label class="trn-place"
        >${side.name}
        <select name="place_${side.side_id}" class="lanstage-input">
          ${m.sides.map((_x, j) => html`<option value="${String(j + 1)}" ${i === j ? html` selected` : ""}>${String(j + 1)}.</option>`)}
        </select></label
      >`,
  );
  return html`<details class="trn-result">
    <summary>${m.label}: record a game</summary>
    ${form(base, html`<input type="hidden" name="op" value="game" /><input type="hidden" name="match" value="${m.id}" />${places}${button({ label: "Save the result", variant: "secondary" })}`)}
  </details>`;
}

export function timeline(l: Loaded, run: RunView, zone: string, me: string): Html {
  const base = `crew/sessions/${l.s.id}`;
  const locked = run.state !== "setup";
  const over = run.state === "done" || run.state === "cancelled";
  // A pending step with a done one after it was passed over (the run is not made to take every step).
  const lastDone = run.steps.reduce((n, s, i) => (s.state === "done" ? i : n), -1);
  const skipped = (s: RunStep, i: number) => s.state === "pending" && (over || i < lastDone);
  const nowAt = over ? -1 : run.steps.findIndex((s, i) => s.state === "pending" && !skipped(s, i));
  const rows = run.steps.map((s, i) =>
    stepRow(base, s, {
      number: i + 3,
      current: i === nowAt,
      zone,
      locked,
      skipped: skipped(s, i),
      ...(s.step === "make_teams" ? { teamMaker: `/tournament/${base}/teams` } : {}),
    }),
  );
  // The two schedule steps count as done as the rows show them: sign-up no longer open, lobby opened.
  const done =
    run.steps.filter((s) => s.state === "done").length +
    (l.s.status === "registration_open" ? 0 : 1) +
    (l.s.lobby_opened_at === null ? 0 : 1);
  const last = run.steps.findLast((s) => s.state === "done");
  const lastName = last === undefined ? "" : (STEP_TEXT[last.step]?.[0] ?? last.step).toLowerCase();
  const bracket = isBracket(l.s) && run.matches.length > 0;
  const lastRound = Math.max(0, ...run.matches.map((m) => m.round));
  const row: Row = { number: 0, current: false, zone, locked };
  const play = bracket
    ? html`<section class="trn-play" aria-label="Play">
        <h2 class="trn-section">Round ${String(lastRound)} · matches side by side</h2>
        <div class="lanstage-grid trn-matches">
          ${run.matches.filter((m) => m.round === lastRound).map((m) => matchCard(base, run, m, row, me, m.id))}
        </div>
        ${run.next_round_open ? press(base, "Next round", { variant: "primary", fields: { op: "next_round" } }) : ""}
      </section>`
    : !locked || run.matches[0] === undefined
      ? ""
      : html`<section class="trn-play" aria-label="Play">
          ${matchCard(base, run, run.matches[0], row, me, singleMatchId(l.s.id))}
        </section>`;
  return html`${over ? "" : html`<p class="trn-hint">Nothing moves until you press it. Every step can be stepped back until Lock.</p>`}
    <input type="checkbox" id="trn-done-toggle" class="trn-toggle" />
    <label for="trn-done-toggle" class="trn-donebar"
      ><span class="trn-donebar__count"
        >${String(done)} ${done === 1 ? "step" : "steps"}
        done${last === undefined ? "" : html` <small>· last: ${lastName}</small>`}</span
      ><span class="trn-donebar__show">Show</span><span class="trn-donebar__hide">Hide</span></label
    >
    <ol class="trn-steps">
      ${scheduleRows(l, zone, base)}${rows}
    </ol>
    ${play}`;
}
