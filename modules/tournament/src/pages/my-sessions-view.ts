/**
 * My sessions (mockup 21): every session of the weekend by day. Each row has a tick: one tap on it
 * joins, one tap again leaves, and it saves at once (a plain form, no Save button). The row says
 * its state in words (You are in, Closed, Full, Open again until …) and what else can be done. A PC
 * shows the days side by side; a phone one list with sticky day headings and a jump bar.
 */
import { dayLabel, html, icon, timeLabel } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { SIGN_IN } from "../http.js";
import type { GameLinks } from "../games.js";
import type { SessionView } from "../views.js";
import { gameLinksView } from "./game-links-view.js";
import { PREFIX, form, formKey } from "./kit.js";

export interface Mine {
  session: SessionView;
  registered: boolean;
  state: string | null;
  interest: boolean;
  join_request: string | null;
  closing_soon: boolean;
  overlaps: string[];
}

/**
 * The session's instructions page (D23 A), or nothing. It is another site: a new tab, with no
 * referrer and no hold on this page (`noopener`). The API keeps only https links (validate.ts).
 */
export const howToPlay = (url: string | null, cls: string): Html | string =>
  url === null
    ? ""
    : html`<a href="${url}" target="_blank" rel="noopener noreferrer" class="${cls}"
        >${icon("info")}How to play</a
      >`;

const tickButton = (label: string, on: boolean, disabled: boolean): Html =>
  html`<button
    class="trn-tick${on ? " trn-tick--on" : ""}"
    type="submit"
    aria-pressed="${on ? "true" : "false"}"
    ${disabled ? html` disabled` : ""}
  >
    ${on ? icon("check") : ""}<span class="trn-vh">${label}</span>
  </button>`;

const textButton = (label: string): Html =>
  html`<button class="lanstage-button lanstage-button--secondary" type="submit">${label}</button>`;

/** The tick (or its stand-in), the words beside it and any second action. */
function control(
  m: Mine,
  zone: string,
  signedIn: boolean,
): { tick: Html; state: string; more: Html | string } {
  const s = m.session;
  const base = `sessions/${s.id}`;
  const open = s.status === "registration_open";
  const closed = s.status === "registration_closed";
  const full = s.places !== null && s.registered_count >= s.places && !m.registered;
  const left = s.places === null ? null : s.places - s.registered_count;
  const reopened = s.registration_reopened_until !== null && open;
  const signInTick = html`<a
    class="trn-tick"
    href="${SIGN_IN}?next=${encodeURIComponent(PREFIX)}"
    aria-label="Sign in to join ${s.name}"
  ></a>`;
  const off = (why: string): Html =>
    form(`${base}/join`, tickButton(`${s.name}: ${why}`, false, true), "trn-tickform");
  if (m.registered && m.state === "cant_make_it")
    return {
      tick: off("you told the crew you can't make it"),
      state: "You told the crew you can't make it",
      more: form(`${base}/join`, textButton("I can make it after all"), "trn-press"),
    };
  if (m.registered && open)
    return {
      tick: form(`${base}/leave`, tickButton(`Leave ${s.name}`, true, false), "trn-tickform"),
      state: reopened
        ? `You are in · open again until ${timeLabel(s.registration_reopened_until as string, zone)}`
        : "You are in",
      more: "",
    };
  if (m.registered && closed)
    return {
      tick: form(`${base}/leave`, tickButton(`${s.name}: you are in`, true, true), "trn-tickform"),
      state: "You are in",
      more: html`${form(`${base}/leave`, textButton("I can't make it"), "trn-press")}
        <p class="trn-hint">After the close, leaving asks the crew.</p>`,
    };
  if (m.registered)
    return {
      tick: form(`${base}/leave`, tickButton(`${s.name}: you are in`, true, true), "trn-tickform"),
      state:
        s.status === "finished"
          ? "You played"
          : s.status === "cancelled"
            ? "Cancelled"
            : "You play",
      more: "",
    };
  if (s.is_final)
    return {
      tick: off("only the finalists play"),
      state: "The final's players are the finalists",
      more: "",
    };
  if (open && !full) {
    const places =
      left === null ? "Open" : `Open · ${String(left)} ${left === 1 ? "place" : "places"} left`;
    return {
      tick: signedIn
        ? form(`${base}/join`, tickButton(`Join ${s.name}`, false, false), "trn-tickform")
        : signInTick,
      state: reopened
        ? `${places} · open again until ${timeLabel(s.registration_reopened_until as string, zone)}`
        : places,
      more: "",
    };
  }
  if (open && full) return { tick: off("full"), state: "Full", more: "" };
  if (closed)
    return {
      tick: off("sign-up closed"),
      state: "Closed",
      more: !signedIn
        ? ""
        : m.join_request === "pending"
          ? html`<p class="trn-hint">You asked to join; the crew answers.</p>`
          : form(`${base}/ask`, textButton("Ask to join"), "trn-press"),
    };
  if (s.status === "scheduled")
    return {
      tick: off("sign-up is not open yet"),
      state: `Opens ${timeLabel(s.registration_opens_at ?? s.registration_closes_at, zone)}`,
      more: !signedIn
        ? ""
        : form(
            `${base}/${m.interest ? "forget" : "remind"}`,
            textButton(m.interest ? "Don't remind me" : "Remind me"),
            "trn-press",
          ),
    };
  return {
    tick: off("not open"),
    state:
      s.status === "cancelled" ? "Cancelled" : s.status === "finished" ? "Finished" : "Playing now",
    more: "",
  };
}

/** The dev reader's sample of the player's match (pages/sample-shot.ts), dev servers only. */
const sampleLink = (session: string): Html =>
  html`<p class="trn-hint">
    Dev:
    <a href="${PREFIX}sessions/${session}/sample-shot" download
      >download a sample score screen of your match</a
    >, then send it.
  </p>`;

/** A player's score screen while they play (D26 B): it counts only when the game master adds it. */
const screenForm = (session: string, sample: boolean): Html =>
  html`<form
    method="post"
    action="${PREFIX}sessions/${session}/screen"
    enctype="multipart/form-data"
    class="trn-shotform"
    data-autosubmit
  >
    ${formKey()}<label class="lanstage-button lanstage-button--secondary"
      ><input
        class="trn-tile__file"
        type="file"
        name="screen"
        accept="image/jpeg,image/png,image/webp"
        required
      />Send the score screen</label
    ><button class="lanstage-button lanstage-button--secondary" type="submit" data-js-hide>
      Send
    </button>
    <p class="trn-hint">The game master checks it; it counts only when they add it.</p>
    ${sample ? sampleLink(session) : ""}
  </form>`;

export function row(
  m: Mine,
  zone: string,
  names: Map<string, string>,
  signedIn: boolean,
  sample: ReadonlySet<string>,
  links?: ReadonlyMap<string, GameLinks>,
): Html {
  const s = m.session;
  const c = control(m, zone, signedIn);
  const closes = s.registration_reopened_until ?? s.registration_closes_at;
  const open = s.status === "registration_open";
  const kind = s.settings.team_size > 1 ? `Teams of ${String(s.settings.team_size)}` : "Solo";
  const meta = [
    kind,
    s.places === null ? null : `${String(s.places)} ${s.places === 1 ? "place" : "places"}`,
    open ? `closes ${timeLabel(closes, zone)}` : null,
    s.registered_count === 0 ? null : `${String(s.registered_count)} signed up`,
  ].filter((x) => x !== null);
  const overlap =
    m.registered && m.overlaps.length > 0
      ? html`<p class="trn-warn">
          ${icon("warn")} At the same time as
          ${m.overlaps.map((id) => names.get(id) ?? "another session").join(", ")}
        </p>`
      : "";
  return html`<li class="trn-row${m.registered ? " trn-row--in" : ""}">
    <span class="trn-row__time">${timeLabel(s.starts_at, zone)}</span>
    <div class="trn-row__body">
      <p class="trn-row__name">
        ${s.name}${s.is_final ? html` <span class="trn-tag">final</span>` : ""}${m.closing_soon ? html` <span class="trn-tag trn-tag--on">${s.last_call ? "Last call" : "Closing soon"}</span>` : ""}
      </p>
      <p class="trn-row__meta">${meta.join(" · ")}</p>
      ${s.instructions_url === null ? "" : html`<p>${howToPlay(s.instructions_url, "trn-row__how")}</p>`}
      ${s.game.id === null ? "" : gameLinksView(links?.get(s.game.id))}
      <p class="trn-row__state">${c.state}</p>
      ${m.registered && s.settings.team_size > 1 ? html`<p class="trn-hint">Solo: the crew places you in a team. Ticked as a solo player; a group makes a team.</p>` : ""}
      ${overlap}${c.more}${m.registered && s.status === "running" ? screenForm(s.id, sample.has(s.id)) : ""}
    </div>
    ${c.tick}
  </li>`;
}

export function days(
  list: { date: string; sessions: unknown[] }[],
  zone: string,
  names: Map<string, string>,
  signedIn: boolean,
  sample: ReadonlySet<string>,
  links?: ReadonlyMap<string, GameLinks>,
): Html {
  const label = (d: { date: string; sessions: unknown[] }) =>
    dayLabel((d.sessions as Mine[])[0]?.session.starts_at ?? `${d.date}T12:00:00Z`, zone);
  return html`<nav class="trn-jump" aria-label="Days">
      ${list.map((d) => html`<a class="trn-chipbtn" href="#day-${d.date}">${label(d)}</a>`)}
    </nav>
    <div class="trn-days">
      ${list.map(
        (d) =>
          html`<section class="trn-day" id="day-${d.date}">
            <h2 class="trn-day__title">${label(d)}</h2>
            <ul class="trn-rows">
              ${(d.sessions as Mine[]).map((m) => row(m, zone, names, signedIn, sample, links))}
            </ul>
          </section>`,
      )}
    </div>`;
}
