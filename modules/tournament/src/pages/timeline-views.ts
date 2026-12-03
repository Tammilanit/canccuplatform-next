/**
 * The game master's timeline for one session (design section 5, mockup plan-timeline): the
 * schedule's steps, then the run's, each with its instructions, what it will do and its button;
 * "not needed" for a mode that skips it; who runs it and the take-over; undo until Lock; a
 * bracket's matches side by side, each with its own steps. Pure: the page gives it the session
 * and its run.
 */
import { attrs, button, html, icon, timeLabel } from "@canccu/ui";
import type { Html } from "@canccu/ui";
import type { Loaded } from "../store.js";
import type { RunMatch, RunStep, RunView } from "../types.js";
import { isBracket } from "../views.js";
import { form, press } from "./kit.js";

/** Each step's name, what to do and what pressing it does (the mockup's words). */
export const STEP_TEXT: Record<string, [string, string]> = {
  move_to_lobby: [
    "Move to lobby",
    "Moves the signed-up people who are in voice into the lobby. Games run late: press it when they are free.",
  ],
  take_roster: [
    "Take the roster",
    "A snapshot of the lobby: who is in, who signed up but is not in voice, and who is there without signing up (possible).",
  ],
  make_teams: [
    "Make the teams",
    "Random or balanced, keep-apart pairs held, leftovers placed by hand. Open the team maker.",
  ],
  announce: [
    "Announce the teams",
    "Teams on the screen, people moved to their team rooms, an urgent message to whoever is not in voice.",
  ],
  lock_and_start: [
    "Lock and start",
    "Locks the teams and the people, and takes the rooms' roster for scoring. After it: only Cancel, Delay or Restart.",
  ],
  start_scoring: [
    "Start scoring",
    "The screen says the match is over and the scores are being settled.",
  ],
  score_ready: [
    "Score ready",
    "The reveal on the screen; the session's points and the standings update.",
  ],
  start: ["Start", "The match starts on the screen."],
};

const at = (iso: string | null, zone: string) => (iso === null ? "" : timeLabel(iso, zone));

function stepRow(
  base: string,
  s: RunStep,
  o: {
    number: number;
    current: boolean;
    zone: string;
    match?: string;
    locked: boolean;
    /** A step the run went past without it (or never needed): nothing to press. */
    skipped?: boolean;
    teamMaker?: string;
  },
): Html {
  const [title, does] = STEP_TEXT[s.step] ?? [s.step, ""];
  const fields: Record<string, string> = {
    op: o.match === undefined ? "step" : "match_step",
    step: s.step,
  };
  if (o.match !== undefined) fields.match = o.match;
  const shown = o.skipped === true ? "skipped" : s.state;
  const state =
    shown === "skipped"
      ? html`<span class="trn-step__who">Skipped</span>`
      : s.state === "done"
        ? html`<span class="trn-step__who"
            >${s.taken_by?.name ?? "Done"} · ${at(s.taken_at, o.zone)}</span
          >`
        : s.state === "not_needed"
          ? html`<span class="trn-step__who">Not needed in this mode</span>`
          : "";
  const action =
    shown === "skipped"
      ? ""
      : s.state === "done"
        ? s.undoable && !o.locked
          ? press(base, "Undo", { fields: { op: "undo", step: s.step } })
          : ""
        : s.state === "pending"
          ? html`${o.teamMaker === undefined ? "" : html`<a class="canccu-button canccu-button--secondary" href="${o.teamMaker}">Open the team maker</a>`}${press(base, title, { variant: o.current ? "primary" : "secondary", fields })}`
          : "";
  return html`<li class="trn-step trn-step--${shown}${o.current ? " trn-step--now" : ""}">
    <span class="trn-step__mark"
      >${s.state === "done" ? icon("check") : s.state === "not_needed" || shown === "skipped" ? "–" : String(o.number)}</span
    >
    <div class="trn-step__body">
      <p class="trn-step__title">${title}</p>
      ${state}
      <p class="trn-step__does">${does}</p>
    </div>
    <div class="trn-step__act">${action}</div>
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
      ? `Opens at ${at(new Date(s.registration_opens_at ?? s.created_at).toISOString(), zone)} · ${count}`
      : open
        ? `Open until ${at(closes, zone)} · ${count}`
        : `Closed · ${count}`;
  const locked = s.status === "running" || s.status === "finished" || s.status === "cancelled";
  const lobbyAt = new Date(
    new Date(s.starts_at).getTime() - l.t.settings.lobby_minutes * 60_000,
  ).toISOString();
  const lobbySkipped = locked && s.lobby_opened_at === null;
  return html`<li class="trn-step trn-step--${open ? "pending" : "done"}">
      <span class="trn-step__mark">${open ? "1" : icon("check")}</span>
      <div class="trn-step__body">
        <p class="trn-step__title">Sign-up</p>
        <span class="trn-step__who">by the schedule</span>
        <p class="trn-step__does">${signup}</p>
      </div>
      <div class="trn-step__act">
        ${locked ? "" : open ? press(`${base}/close`, "Close now") : press(`${base}/reopen`, "Reopen for 15 min", { fields: { minutes: "15" } })}
      </div>
    </li>
    <li
      class="trn-step trn-step--${lobbySkipped ? "skipped" : s.lobby_opened_at === null ? "pending" : "done"}"
    >
      <span class="trn-step__mark"
        >${lobbySkipped ? "–" : s.lobby_opened_at === null ? "2" : icon("check")}</span
      >
      <div class="trn-step__body">
        <p class="trn-step__title">Lobby opens</p>
        <span class="trn-step__who">by the schedule</span>
        <p class="trn-step__does">
          ${lobbySkipped ? "Skipped: the session went on without it." : s.lobby_opened_at === null ? `Opens by itself at ${at(lobbyAt, zone)}; people may join on their own.` : `Opened at ${at(new Date(s.lobby_opened_at).toISOString(), zone)}.`}
        </p>
      </div>
      <div class="trn-step__act">
        ${s.lobby_opened_at === null && !locked ? press(base, "Open it now", { fields: { op: "lobby" } }) : ""}
      </div>
    </li>`;
}

/** Who runs it, and the one-tap take-over (pizza's take-over). */
export function runnerBar(
  base: string,
  runner: RunView["runner"],
  me: string,
  match?: string,
): Html {
  const fields: Record<string, string> = { op: match === undefined ? "run" : "match_run" };
  if (match !== undefined) fields.match = match;
  if (runner === null)
    return html`<div class="trn-runner">
      <span>Nobody runs ${match === undefined ? "this session" : "this match"} yet.</span
      >${press(base, match === undefined ? "Run this session" : "Run this match", { variant: "primary", fields })}
    </div>`;
  const mine = runner.user_id === me;
  return html`<div class="trn-runner${mine ? " trn-runner--mine" : ""}">
    <span class="trn-runner__who">${icon("users")} Run by ${mine ? "you" : runner.name}</span
    >${mine ? "" : press(base, "Take over", { fields: { ...fields, take_over: "true" } })}
  </div>`;
}

/** A bracket match: its sides, its own steps and runner, and its result form. */
function matchCard(base: string, run: RunView, m: RunMatch, zone: string, me: string): Html {
  const ended = m.state === "scored" || run.state === "done" || run.state === "cancelled";
  const pendingAt = ended ? -1 : m.steps.findIndex((s) => s.state === "pending");
  const places = m.sides.map(
    (side, i) =>
      html`<label class="trn-place"
        >${side.name}
        <select name="place_${side.side_id}">
          ${m.sides.map((_x, j) => html`<option${attrs({ value: String(j + 1), selected: i === j })}>${String(j + 1)}.</option>`)}
        </select></label
      >`,
  );
  const result =
    m.state === "playing" || m.state === "scoring"
      ? html`<details class="trn-result">
          <summary>Record a game</summary>
          ${form(base, html`<input type="hidden" name="op" value="game" /><input type="hidden" name="match" value="${m.id}" />${places}${button({ label: "Save the result", variant: "secondary" })}`)}
        </details>`
      : "";
  return html`<article class="canccu-card trn-match trn-match--${m.state}">
    <h3 class="trn-match__title">${m.label}</h3>
    <p class="trn-match__sides">
      ${m.sides.map((s) => s.name).join(" vs ")}${m.winner === null ? "" : html` · winner <b>${m.sides.find((s) => s.side_id === m.winner)?.name ?? ""}</b>`}
    </p>
    ${ended ? "" : runnerBar(base, m.runner, me, m.id)}
    <ol class="trn-steps trn-steps--small">
      ${m.steps.map((s, i) => stepRow(base, s, { number: i + 1, current: i === pendingAt, zone, match: m.id, locked: true, skipped: ended && s.state === "pending" }))}
    </ol>
    ${result}
    ${m.state === "playing" || m.state === "scoring" ? press(base, "Restart after a crash", { fields: { op: "restart", match: m.id } }) : ""}
  </article>`;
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
      ...(s.step === "make_teams" && s.state === "pending"
        ? { teamMaker: `/tournament/${base}/teams` }
        : {}),
    }),
  );
  const bracket = isBracket(l.s) && run.matches.length > 0;
  const lastRound = Math.max(0, ...run.matches.map((m) => m.round));
  const play = bracket
    ? html`<section class="trn-play" aria-label="Play">
        <h2 class="trn-section">Round ${String(lastRound)} · matches side by side</h2>
        <div class="canccu-grid trn-matches">
          ${run.matches.filter((m) => m.round === lastRound).map((m) => matchCard(base, run, m, zone, me))}
        </div>
        ${run.next_round_open ? press(base, "Next round", { variant: "primary", fields: { op: "next_round" } }) : ""}
      </section>`
    : !locked || run.matches[0] === undefined
      ? ""
      : html`<section class="trn-play" aria-label="Play">
          ${matchCard(base, run, run.matches[0], zone, me)}
        </section>`;
  return html`${over ? "" : runnerBar(base, run.runner, me)}
    ${over ? "" : html`<p class="trn-hint">Nothing moves until you press it. Every step can be stepped back until Lock.</p>`}
    <ol class="trn-steps">
      ${scheduleRows(l, zone, base)}${rows}
    </ol>
    ${play}`;
}
