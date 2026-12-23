/**
 * The crew's Sessions page body (mockup 05, part 1): day chips, a summary line, and one row per
 * session by day, in time order: its start with "to <end>", its state, what the schedule does
 * next, and Edit. Pure: the page gives it the sessions.
 */
import { dayLabel, emptyState, html, timeLabel } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { Loaded } from "../store.js";
import { timingOf } from "../timings.js";
import { sessionName } from "../views.js";
import { PREFIX } from "./kit.js";

export const STATUS: Record<string, string> = {
  scheduled: "Sign-up not open yet",
  registration_open: "Sign-up open",
  registration_closed: "Sign-up closed",
  running: "Running",
  finished: "Done",
  cancelled: "Cancelled",
};
const PILL: Record<string, string> = {
  scheduled: "",
  registration_open: "open",
  registration_closed: "",
  running: "live",
  finished: "done",
  cancelled: "off",
};
const MINUTE = 60_000;

const dayKey = (d: Date, zone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

const iso = (d: Date) => new Date(d).toISOString();

/** The end the row shows: the session's own, else its start and the matches' length. */
function endOf(l: Loaded): { at: Date; exact: boolean } {
  const s = l.s;
  if (s.ends_at !== null) return { at: new Date(s.ends_at), exact: true };
  const length = s.settings.match_minutes * Math.max(1, s.settings.rounds, s.settings.best_of);
  return { at: new Date(new Date(s.starts_at).getTime() + length * MINUTE), exact: false };
}

/** What the schedule does by itself next (design section 5): the next timed step, or who moves on. */
export function nextAutomatic(l: Loaded, zone: string): string {
  const s = l.s;
  const when = (d: Date) => timeLabel(iso(d), zone);
  switch (s.status) {
    case "scheduled":
      return `Next, automatic: sign-up opens ${when(new Date(s.registration_opens_at ?? s.created_at))}`;
    case "registration_open":
      return `Next, automatic: sign-up closes ${when(new Date(s.registration_reopened_until ?? s.registration_closes_at))}`;
    case "registration_closed":
      return s.lobby_opened_at === null
        ? `Next, automatic: the lobby opens ${when(new Date(new Date(s.starts_at).getTime() - timingOf(l.t.settings, "lobby_minutes") * MINUTE))}`
        : "Next: the game master runs it";
    case "running":
      return s.run?.runner ? `Run by ${s.run.runner.name}` : "Next: the game master runs it";
    case "finished":
      return "Results are saved";
    default:
      return s.cancel_reason ?? "Cancelled";
  }
}

function row(l: Loaded, zone: string, lead: boolean): Html {
  const s = l.s;
  const end = endOf(l);
  const places = s.places === null ? "" : ` of ${String(s.places)}`;
  const full = s.places !== null && l.registrations.length >= s.places;
  const meta = [
    s.place,
    s.settings.team_size > 1 ? `teams of ${String(s.settings.team_size)}` : "solo",
    `${String(l.registrations.length)}${places} signed up`,
    full ? "Full" : null,
  ].filter((x) => x !== null && x !== "");
  return html`<li class="trn-srow">
    <a class="trn-srow__main" href="${PREFIX}crew/sessions/${s.id}">
      <span class="trn-srow__time"
        ><b>${timeLabel(iso(s.starts_at), zone)}</b
        ><small>${end.exact ? "to" : "about"} ${timeLabel(iso(end.at), zone)}</small></span
      >
      <span class="trn-srow__what">
        <span class="trn-srow__name"
          >${sessionName(s)}${s.is_final ? html` <span class="trn-tag">final</span>` : ""}</span
        >
        <span class="trn-srow__meta">${meta.join(" · ")}</span>
        <span class="trn-srow__next">${nextAutomatic(l, zone)}</span>
      </span>
    </a>
    <span class="trn-srow__side"
      ><span class="trn-pill trn-pill--${PILL[s.status] ?? ""}"
        >${STATUS[s.status] ?? s.status}</span
      >${lead ? html`<a class="lanstage-button lanstage-button--secondary" href="${PREFIX}crew/sessions/${s.id}/edit">Edit</a>` : ""}</span
    >
  </li>`;
}

/** "6 sessions · 1 open · 1 running · 2 done · 312 players registered". */
export function summary(sessions: Loaded[]): string {
  const n = (st: string) => sessions.filter((l) => l.s.status === st).length;
  const people = new Set(sessions.flatMap((l) => l.registrations.map((r) => r.user_id)));
  const part = (count: number, label: string) => (count === 0 ? [] : [`${String(count)} ${label}`]);
  return [
    `${String(sessions.length)} ${sessions.length === 1 ? "session" : "sessions"}`,
    ...part(n("registration_open"), "open"),
    ...part(n("running"), "running"),
    ...part(n("finished"), "done"),
    `${String(people.size)} ${people.size === 1 ? "player" : "players"} registered`,
  ].join(" · ");
}

export function sessionList(zone: string, sessions: Loaded[], lead: boolean): Html {
  if (sessions.length === 0)
    return emptyState({
      icon: "flag",
      title: "No sessions yet",
      text: "A session is one game of the tournament: people sign up, the game master runs it from its timeline.",
      ...(lead
        ? {
            action: html`<a
              class="lanstage-button lanstage-button--primary"
              href="${PREFIX}crew/new"
              >New session</a
            >`,
          }
        : {}),
    });
  const days = new Map<string, Loaded[]>();
  for (const l of sessions) {
    const k = dayKey(new Date(l.s.starts_at), zone);
    days.set(k, [...(days.get(k) ?? []), l]);
  }
  const label = (list: Loaded[]) => dayLabel(iso((list[0] as Loaded).s.starts_at), zone);
  return html`<p class="trn-summary">${summary(sessions)}</p>
    <nav class="trn-daychips" aria-label="Days">
      ${[...days].map(([k, list]) => html`<a class="trn-chipbtn" href="#day-${k}">${label(list)} · ${String(list.length)}</a>`)}
    </nav>
    ${[...days].map(
      ([k, list]) =>
        html`<section class="trn-day" id="day-${k}">
          <h2 class="trn-day__heading">
            ${label(list)} · ${String(list.length)} ${list.length === 1 ? "session" : "sessions"}
          </h2>
          <ul class="trn-slist">
            ${list.map((l) => row(l, zone, lead))}
          </ul>
        </section>`,
    )}`;
}
