/**
 * The Games page's parts (#1267; plan-hub-games, the pack's sheets 02, 03 and 10): the search,
 * the hot card, Following, Main games and Most played here. The form is a ranked list, not a grid
 * (L2 A): the order is the information. Words per L7, with "Main games" for Featured.
 */
import { number } from "@lanstage/kit";
import { html } from "@lanstage/ui";
import type { Html, Slot } from "@lanstage/ui";
import type { Game } from "../model.js";
import type { Row } from "./data.js";
import { PREFIX, signInTo } from "./kit.js";
import type { Words } from "./messages.js";
import { ground, thumb } from "./pictures.js";

/** The widest the hot card is drawn (a PC's half row); its picture holds up to 1.5× (L3). */
const HOT_WIDTH = 640;

/** What a row says under the name: now, the hours here, or that nobody plays yet. */
export function line(r: Row, { t }: Words): string {
  const hours = r.hours > 0 ? t("row.hours", { n: r.hours }) : "";
  if (r.now > 0) return [t("row.now", { n: r.now }), hours].filter(Boolean).join(" · ");
  if (hours !== "") return t("row.nobody_now", { hours });
  return t(r.here ? "row.nobody_yet" : "row.not_here_yet");
}

/**
 * The follow star: a form, so it works without script. `followed` null: no star (a guest, or
 * Notify not answering, so the page never claims a follow it cannot see).
 */
export function star(g: Game, followed: boolean | null, { t }: Words, back = ""): Slot {
  if (followed === null) return "";
  const action = `${PREFIX}${g.id}/${followed ? "unfollow" : "follow"}${back}`;
  return html`<form class="games-star" method="post" action="${action}">
    <button
      type="submit"
      class="games-star__button${followed ? " games-star__button--on" : ""}"
      aria-pressed="${followed ? "true" : "false"}"
      aria-label="${t(followed ? "star.unfollow" : "star.follow", { name: g.name })}"
    ></button>
  </form>`;
}

export function rowView(r: Row, follows: Set<string> | null, w: Words, back = ""): Html {
  return html`<li class="games-row" data-game="${r.game.id}">
    <a class="games-row__link" href="${PREFIX}${r.game.id}">
      ${thumb(r.game)}
      <span class="games-row__text"><b>${r.game.name}</b><small>${line(r, w)}</small></span>
    </a>
    ${star(r.game, follows === null ? null : follows.has(r.game.id), w, back)}
  </li>`;
}

export function section(id: string, title: string, list: Slot, note: Slot = ""): Html {
  return html`<section class="games-section" id="${id}" aria-labelledby="${id}-title">
    <h2 class="games-section__title" id="${id}-title">${title}</h2>
    ${list}${note ? html`<p class="games-section__note">${note}</p>` : ""}
  </section>`;
}

export const listOf = (rows: Html[]): Html =>
  html`<ul class="games-list">
    ${rows}
  </ul>`;

/** The search over Discord's list (the U1 note): a plain GET form, its results under it. */
export const searchForm = (q: string, { t }: Words): Html =>
  html`<form class="games-search" method="get" action="${PREFIX}" role="search">
    <label class="games-vh" for="games-q">${t("search.label")}</label>
    <input
      class="lanstage-input"
      id="games-q"
      name="q"
      type="search"
      maxlength="60"
      placeholder="${t("search.label")}"
      value="${q}"
    />
    ${
      q === ""
        ? ""
        : html`<a class="games-search__clear" href="${PREFIX}" aria-label="${t("search.clear")}"
            >✕</a
          >`
    }
    <button class="lanstage-button lanstage-button--secondary" type="submit">
      ${t("search.button")}
    </button>
  </form>`;

/**
 * The hot game, big, while its surge lasts (Q3: in the hero, never a takeover): the picture as its
 * ground, the name, the count big and the follow star. The name is the card's link; the star is a
 * form of its own beside it, since a form cannot sit inside a link.
 */
export function hotCard(r: Row, followed: boolean | null, w: Words): Html {
  return html`<section class="games-hot" aria-labelledby="games-hot-name">
    ${ground(r.game, HOT_WIDTH, "games-hot")}
    <span class="games-badge">${w.t("hot.badge")}</span>
    ${star(r.game, followed, w)}
    <div class="games-hot__text">
      <a class="games-hot__name" id="games-hot-name" href="${PREFIX}${r.game.id}">${r.game.name}</a>
      <p class="games-count"><b>${number(r.now, w.lang)}</b><span>${w.t("hot.playing")}</span></p>
    </div>
  </section>`;
}

/** A guest's card: a follow needs a person (U2); signing in comes back to `back`. */
export const signInCard = ({ t }: Words, back = PREFIX): Html =>
  html`<div class="games-signin">
    <p><b>${t("signin.title")}</b><br />${t("signin.text")}</p>
    <a class="lanstage-button lanstage-button--primary" href="${signInTo(back)}"
      >${t("signin.button")}</a
    >
  </div>`;

/** How the person hears a followed game: the `game` topic's personal part (notify.md). */
export interface Hearing {
  push: boolean;
  discord_dm: boolean;
}

const toggle = (name: string, label: string, on: boolean): Html =>
  html`<label class="games-toggle">
    <span>${label}</span>
    <input type="checkbox" name="${name}" value="1" role="switch" ${on ? "checked" : ""} />
  </label>`;

/**
 * How the person hears it, a push and a Discord message, which Done saves in Notify. When Notify
 * did not answer the read there are no switches: shown as defaults, Done would save them over
 * the person's own choice.
 */
const hearingForm = (g: Game, hearing: Hearing | null, t: Words["t"]): Html =>
  hearing === null
    ? html`<div class="games-hearing">
        <h2 class="games-section__title">${t("hearing.title")}</h2>
        <p class="lanstage-muted">${t("hearing.unread")}</p>
        <a class="lanstage-button lanstage-button--primary lanstage-button--block" href="${PREFIX}"
          >${t("hearing.done")}</a
        >
      </div>`
    : html`<form class="games-hearing" method="post" action="${PREFIX}${g.id}/hearing">
        <h2 class="games-section__title">${t("hearing.title")}</h2>
        <input type="hidden" name="sent" value="1" />
        ${toggle("push", t("hearing.push"), hearing.push)}
        ${toggle("discord_dm", t("hearing.discord"), hearing.discord_dm)}
        <button
          class="lanstage-button lanstage-button--primary lanstage-button--block"
          type="submit"
        >
          ${t("hearing.done")}
        </button>
      </form>`;

/**
 * The confirmation after a follow (sheet 04, plan-hub-games): the gold star, what the follow
 * means, and how the person hears it; `hearing` null: Notify did not answer its read.
 */
export const followedNote = (
  g: Game,
  here: boolean,
  event: string | undefined,
  hearing: Hearing | null,
  { t }: Words,
): Html =>
  html`<section class="games-followed" aria-labelledby="games-followed-title" role="status">
    <div class="games-followed__note">
      <p class="games-followed__title" id="games-followed-title">
        <span class="games-followed__star" aria-hidden="true">★</span>${t("followed.title", {
          name: g.name,
        })}
      </p>
      <p>${event === undefined ? t("followed.text_no_event") : t("followed.text", { event })}</p>
      ${here ? "" : html`<p class="games-followed__small">${t("followed.not_listed")}</p>`}
    </div>
    ${hearingForm(g, hearing, t)}
  </section>`;

/** A follow or unfollow Notify refused (the follow limit) or did not answer: nothing changed. */
export const notSavedNote = (name: string, on: boolean, { t }: Words): Html =>
  html`<div class="lanstage-notice lanstage-notice--warn games-followed-warn" role="alert">
    <div class="lanstage-notice__body">
      <p class="lanstage-notice__title">
        ${t(on ? "not_saved.follow" : "not_saved.unfollow", { name })}
      </p>
      <p>${t("not_saved.text")}</p>
    </div>
  </div>`;

/** Done's save Notify refused or did not answer. */
export const hearingNotSaved = ({ t }: Words): Html =>
  html`<div class="lanstage-notice lanstage-notice--warn games-followed-warn" role="alert">
    <div class="lanstage-notice__body">
      <p class="lanstage-notice__title">${t("hearing.not_saved_title")}</p>
      <p>${t("hearing.not_saved_text")}</p>
    </div>
  </div>`;
