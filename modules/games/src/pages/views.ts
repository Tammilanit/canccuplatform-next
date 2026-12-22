/**
 * The Games page's parts (#1267; plan-hub-games, the pack's sheets 02, 03 and 10): the search,
 * the hot card, Following, Main games and Most played here. The form is a ranked list, not a grid
 * (L2 A): the order is the information. Words per L7, with "Main games" for Featured.
 */
import { html } from "@lanstage/ui";
import type { Html, Slot } from "@lanstage/ui";
import type { Game } from "../model.js";
import type { Row } from "./data.js";
import { PREFIX, signInTo } from "./kit.js";
import { ground, thumb } from "./pictures.js";

/** The widest the hot card is drawn (a PC's half row); its picture holds up to 1.5× (L3). */
const HOT_WIDTH = 640;

/** What a row says under the name: now, the hours here, or that nobody plays yet. */
export function line(r: Row, nobody = "Nobody playing yet"): string {
  const hours = r.hours > 0 ? `${String(r.hours)} h here` : "";
  if (r.now > 0) return [`${String(r.now)} playing now`, hours].filter(Boolean).join(" · ");
  if (hours !== "") return `Nobody right now · ${hours}`;
  return r.here ? nobody : "Not played here yet";
}

/**
 * The follow star: a form, so it works without script. `followed` null: no star (a guest, or
 * Notify not answering, so the page never claims a follow it cannot see).
 */
export function star(g: Game, followed: boolean | null, back = ""): Slot {
  if (followed === null) return "";
  const action = `${PREFIX}${g.id}/${followed ? "unfollow" : "follow"}${back}`;
  return html`<form class="games-star" method="post" action="${action}">
    <button
      type="submit"
      class="games-star__button${followed ? " games-star__button--on" : ""}"
      aria-pressed="${followed ? "true" : "false"}"
      aria-label="${followed ? `Unfollow ${g.name}` : `Follow ${g.name}`}"
    ></button>
  </form>`;
}

export function rowView(r: Row, follows: Set<string> | null, back = "", nobody?: string): Html {
  return html`<li class="games-row" data-game="${r.game.id}">
    <a class="games-row__link" href="${PREFIX}${r.game.id}">
      ${thumb(r.game)}
      <span class="games-row__text"><b>${r.game.name}</b><small>${line(r, nobody)}</small></span>
    </a>
    ${star(r.game, follows === null ? null : follows.has(r.game.id), back)}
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
export const searchForm = (q: string): Html =>
  html`<form class="games-search" method="get" action="${PREFIX}" role="search">
    <label class="games-vh" for="games-q">Find any game to follow</label>
    <input
      class="lanstage-input"
      id="games-q"
      name="q"
      type="search"
      maxlength="60"
      placeholder="Find any game to follow"
      value="${q}"
    />
    ${
      q === ""
        ? ""
        : html`<a class="games-search__clear" href="${PREFIX}" aria-label="Clear the search">✕</a>`
    }
    <button class="lanstage-button lanstage-button--secondary" type="submit">Search</button>
  </form>`;

/**
 * The hot game, big, while its surge lasts (Q3: in the hero, never a takeover): the picture as its
 * ground, the name, the count big and the follow star. The name is the card's link; the star is a
 * form of its own beside it, since a form cannot sit inside a link.
 */
export function hotCard(r: Row, followed: boolean | null): Html {
  return html`<section class="games-hot" aria-labelledby="games-hot-name">
    ${ground(r.game, HOT_WIDTH, "games-hot")}
    <span class="games-badge">Hot now</span>
    ${star(r.game, followed)}
    <div class="games-hot__text">
      <a class="games-hot__name" id="games-hot-name" href="${PREFIX}${r.game.id}">${r.game.name}</a>
      <p class="games-count"><b>${String(r.now)}</b><span>playing right now</span></p>
    </div>
  </section>`;
}

/** A guest's card: a follow needs a person (U2); signing in comes back to `back`. */
export const signInCard = (back = PREFIX): Html =>
  html`<div class="games-signin">
    <p><b>Follow games you like</b><br />Sign in to hear when they get hot here.</p>
    <a class="lanstage-button lanstage-button--primary" href="${signInTo(back)}">Sign in</a>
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
const hearingForm = (g: Game, hearing: Hearing | null): Html =>
  hearing === null
    ? html`<div class="games-hearing">
        <h2 class="games-section__title">How you hear it</h2>
        <p class="lanstage-muted">
          How you hear it can't be shown right now; it stays as you set it.
        </p>
        <a class="lanstage-button lanstage-button--primary lanstage-button--block" href="${PREFIX}"
          >Done</a
        >
      </div>`
    : html`<form class="games-hearing" method="post" action="${PREFIX}${g.id}/hearing">
        <h2 class="games-section__title">How you hear it</h2>
        <input type="hidden" name="sent" value="1" />
        ${toggle("push", "Push on this phone", hearing.push)}
        ${toggle("discord_dm", "Discord message", hearing.discord_dm)}
        <button
          class="lanstage-button lanstage-button--primary lanstage-button--block"
          type="submit"
        >
          Done
        </button>
      </form>`;

/**
 * The confirmation after a follow (sheet 04, plan-hub-games): the gold star, what the follow
 * means, and how the person hears it; `hearing` null: Notify did not answer its read.
 */
export const followedNote = (
  g: Game,
  here: boolean,
  event: string,
  hearing: Hearing | null,
): Html =>
  html`<section class="games-followed" aria-labelledby="games-followed-title" role="status">
    <div class="games-followed__note">
      <p class="games-followed__title" id="games-followed-title">
        <span class="games-followed__star" aria-hidden="true">★</span>You follow ${g.name}
      </p>
      <p>We'll send a push when many people start playing it at ${event}.</p>
      ${here ? "" : html`<p class="games-followed__small">It won't show in the lists until then.</p>`}
    </div>
    ${hearingForm(g, hearing)}
  </section>`;

/** A follow or unfollow Notify refused (the follow limit) or did not answer: nothing changed. */
export const notSavedNote = (name: string, on: boolean): Html =>
  html`<div class="lanstage-notice lanstage-notice--warn games-followed-warn" role="alert">
    <div class="lanstage-notice__body">
      <p class="lanstage-notice__title">Couldn't ${on ? "follow" : "unfollow"} ${name}</p>
      <p>Nothing changed. Try again in a minute.</p>
    </div>
  </div>`;

/** Done's save Notify refused or did not answer. */
export const hearingNotSaved = (): Html =>
  html`<div class="lanstage-notice lanstage-notice--warn games-followed-warn" role="alert">
    <div class="lanstage-notice__body">
      <p class="lanstage-notice__title">Couldn't save how you hear it</p>
      <p>You still follow the game. Try again in a minute.</p>
    </div>
  </div>`;
