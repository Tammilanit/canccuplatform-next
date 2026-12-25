/**
 * My sessions (mockup 21): every session of the weekend by day. Each row has a tick: one tap on it
 * joins, one tap again leaves, and it saves at once (a plain form, no Save button). The row says
 * its state in words (You are in, Closed, Full, Open again until …) and what else can be done. A PC
 * shows the days side by side; a phone one list with sticky day headings and a jump bar.
 */
import { clock, day } from "@lanstage/kit";
import { html, icon } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { SIGN_IN } from "../http.js";
import type { GameLinks } from "../games.js";
import type { SessionView } from "../views.js";
import { gameLinksView } from "./game-links-view.js";
import { PREFIX, form, formKey } from "./kit.js";
import { english } from "./messages.js";
import type { Translate } from "./messages.js";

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
export const howToPlay = (
  url: string | null,
  cls: string,
  t: Translate = english,
): Html | string =>
  url === null
    ? ""
    : html`<a href="${url}" target="_blank" rel="noopener noreferrer" class="${cls}"
        >${icon("info")}${t("mine.how_to_play")}</a
      >`;

/** What a row needs beyond its session: the reader's words and zone, and the page's knowledge. */
export interface RowContext {
  zone: string;
  t: Translate;
  names: Map<string, string>;
  signedIn: boolean;
  sample: ReadonlySet<string>;
  links?: ReadonlyMap<string, GameLinks> | undefined;
}

const timeOf = (iso: string, o: { zone: string; t: Translate }) =>
  clock(new Date(iso), o.zone, o.t.lang);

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
function control(m: Mine, o: RowContext): { tick: Html; state: string; more: Html | string } {
  const { t, signedIn } = o;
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
    aria-label="${t("mine.sign_in_join", { name: s.name })}"
  ></a>`;
  const off = (why: string): Html =>
    form(`${base}/join`, tickButton(`${s.name}: ${why}`, false, true), "trn-tickform");
  const again = () =>
    t("mine.open_again", { time: timeOf(s.registration_reopened_until as string, o) });
  if (m.registered && m.state === "cant_make_it")
    return {
      tick: off(t("mine.why_cant")),
      state: t("mine.cant"),
      more: form(`${base}/join`, textButton(t("mine.can_after_all")), "trn-press"),
    };
  const inTick = (disabled: boolean) =>
    tickButton(disabled ? `${s.name}: ${t("mine.why_in")}` : t("mine.leave", { name: s.name }), true, disabled); // prettier-ignore
  if (m.registered && open)
    return {
      tick: form(`${base}/leave`, inTick(false), "trn-tickform"),
      state: reopened ? `${t("mine.in")} · ${again()}` : t("mine.in"),
      more: "",
    };
  if (m.registered && closed)
    return {
      tick: form(`${base}/leave`, inTick(true), "trn-tickform"),
      state: t("mine.in"),
      more: html`${form(`${base}/leave`, textButton(t("mine.cant_make_it")), "trn-press")}
        <p class="trn-hint">${t("mine.leave_asks")}</p>`,
    };
  if (m.registered)
    return {
      tick: form(`${base}/leave`, inTick(true), "trn-tickform"),
      state: t(
        s.status === "finished"
          ? "mine.played"
          : s.status === "cancelled"
            ? "mine.cancelled"
            : "mine.play",
      ),
      more: "",
    };
  if (s.is_final)
    return { tick: off(t("mine.why_final")), state: t("mine.final_players"), more: "" };
  if (open && !full) {
    const places = left === null ? t("mine.open") : t("mine.places_left", { n: left });
    return {
      tick: signedIn
        ? form(
            `${base}/join`,
            tickButton(t("mine.join", { name: s.name }), false, false),
            "trn-tickform",
          )
        : signInTick,
      state: reopened ? `${places} · ${again()}` : places,
      more: "",
    };
  }
  if (open && full) return { tick: off(t("mine.why_full")), state: t("mine.full"), more: "" };
  if (closed)
    return {
      tick: off(t("mine.why_closed")),
      state: t("mine.closed"),
      more: !signedIn
        ? ""
        : m.join_request === "pending"
          ? html`<p class="trn-hint">${t("mine.asked")}</p>`
          : form(`${base}/ask`, textButton(t("mine.ask")), "trn-press"),
    };
  if (s.status === "scheduled")
    return {
      tick: off(t("mine.why_not_yet")),
      state: t("mine.opens", {
        time: timeOf(s.registration_opens_at ?? s.registration_closes_at, o),
      }),
      more: !signedIn
        ? ""
        : form(
            `${base}/${m.interest ? "forget" : "remind"}`,
            textButton(t(m.interest ? "mine.forget" : "mine.remind")),
            "trn-press",
          ),
    };
  return {
    tick: off(t("mine.why_not_open")),
    state: t(
      s.status === "cancelled"
        ? "mine.cancelled"
        : s.status === "finished"
          ? "mine.finished"
          : "mine.playing_now",
    ),
    more: "",
  };
}

/** The dev reader's sample (English: dev servers only) of the player's match (pages/sample-shot.ts), dev servers only. */
const sampleLink = (session: string): Html =>
  html`<p class="trn-hint">
    Dev:
    <a href="${PREFIX}sessions/${session}/sample-shot" download
      >download a sample score screen of your match</a
    >, then send it.
  </p>`;

/** A player's score screen while they play (D26 B): it counts only when the game master adds it. */
const screenForm = (session: string, sample: boolean, t: Translate): Html =>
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
      />${t("mine.send_screen")}</label
    ><button class="lanstage-button lanstage-button--secondary" type="submit" data-js-hide>
      ${t("mine.send")}
    </button>
    <p class="trn-hint">${t("mine.screen_hint")}</p>
    ${sample ? sampleLink(session) : ""}
  </form>`;

export function row(m: Mine, o: RowContext): Html {
  const { t } = o;
  const s = m.session;
  const c = control(m, o);
  const closes = s.registration_reopened_until ?? s.registration_closes_at;
  const open = s.status === "registration_open";
  const kind =
    s.settings.team_size > 1 ? t("mine.teams_of", { n: s.settings.team_size }) : t("mine.solo");
  const meta = [
    kind,
    s.places === null ? null : t("mine.places", { n: s.places }),
    open ? t("mine.closes", { time: timeOf(closes, o) }) : null,
    s.registered_count === 0 ? null : t("mine.signed_up", { n: s.registered_count }),
  ].filter((x) => x !== null);
  const overlap =
    m.registered && m.overlaps.length > 0
      ? html`<p class="trn-warn">
          ${icon("warn")}
          ${t("mine.overlap", { names: m.overlaps.map((id) => o.names.get(id) ?? t("mine.another")).join(", ") })}
        </p>`
      : "";
  const tag = (on: boolean, words: string) =>
    html` <span class="trn-tag${on ? " trn-tag--on" : ""}">${words}</span>`;
  return html`<li class="trn-row${m.registered ? " trn-row--in" : ""}">
    <span class="trn-row__time">${timeOf(s.starts_at, o)}</span>
    <div class="trn-row__body">
      <p class="trn-row__name">
        ${s.name}${s.is_final ? tag(false, t("mine.final_tag")) : ""}${m.closing_soon ? tag(true, t(s.last_call ? "mine.last_call" : "mine.closing_soon")) : ""}
      </p>
      <p class="trn-row__meta">${meta.join(" · ")}</p>
      ${s.instructions_url === null ? "" : html`<p>${howToPlay(s.instructions_url, "trn-row__how", t)}</p>`}
      ${s.game.id === null ? "" : gameLinksView(o.links?.get(s.game.id), t)}
      <p class="trn-row__state">${c.state}</p>
      ${m.registered && s.settings.team_size > 1 ? html`<p class="trn-hint">${t("mine.solo_team")}</p>` : ""}
      ${overlap}${c.more}${m.registered && s.status === "running" ? screenForm(s.id, o.sample.has(s.id), t) : ""}
    </div>
    ${c.tick}
  </li>`;
}

export function days(list: { date: string; sessions: unknown[] }[], o: RowContext): Html {
  const label = (d: { date: string; sessions: unknown[] }) =>
    day(new Date((d.sessions as Mine[])[0]?.session.starts_at ?? `${d.date}T12:00:00Z`), o.zone, o.t.lang); // prettier-ignore
  return html`<nav class="trn-jump" aria-label="${o.t("mine.days")}">
      ${list.map((d) => html`<a class="trn-chipbtn" href="#day-${d.date}">${label(d)}</a>`)}
    </nav>
    <div class="trn-days">
      ${list.map(
        (d) =>
          html`<section class="trn-day" id="day-${d.date}">
            <h2 class="trn-day__title">${label(d)}</h2>
            <ul class="trn-rows">
              ${(d.sessions as Mine[]).map((m) => row(m, o))}
            </ul>
          </section>`,
      )}
    </div>`;
}
