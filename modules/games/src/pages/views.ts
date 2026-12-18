/**
 * The Games page's parts (#1267; plan-hub-games, the pack's sheets 02, 03 and 10): the search,
 * the hot card, Following, Main games and Most played here. The form is a ranked list, not a grid
 * (L2 A): the order is the information. Words per L7, with "Main games" for Featured.
 */
import { html, initials } from "@canccu/ui";
import type { Html, Slot } from "@canccu/ui";
import type { Game } from "../model.js";
import type { Row } from "./data.js";
import { PREFIX, signInTo } from "./kit.js";

/** What a row says under the name: now, the hours here, or that nobody plays yet. */
export function line(r: Row, nobody = "Nobody playing yet"): string {
  const hours = r.hours > 0 ? `${String(r.hours)} h here` : "";
  if (r.now > 0) return [`${String(r.now)} playing now`, hours].filter(Boolean).join(" · ");
  if (hours !== "") return `Nobody right now · ${hours}`;
  return r.here ? nobody : "Not played here yet";
}

/** The square icon of a list (the art order's icon), or the name's letters without one. */
export const thumb = (g: Game): Html =>
  g.art.icon === null
    ? html`<span class="games-thumb games-thumb--letters" aria-hidden="true"
        >${initials(g.name)}</span
      >`
    : html`<img class="games-thumb" src="${g.art.icon.url}" alt="" />`;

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
      class="canccu-input"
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
    <button class="canccu-button canccu-button--secondary" type="submit">Search</button>
  </form>`;

/** The hot game, big, while its surge lasts (Q3: in the hero, never a takeover). */
export function hotCard(r: Row): Html {
  const cover = r.game.art.cover;
  return html`<a class="games-hot" href="${PREFIX}${r.game.id}">
    ${
      cover === null
        ? html`<span class="games-hot__ground games-hot__ground--blur" aria-hidden="true"
            >${r.game.art.icon === null ? "" : html`<img src="${r.game.art.icon.url}" alt="" />`}</span
          >`
        : html`<img class="games-hot__ground" src="${cover.url}" alt="" />`
    }
    <span class="games-hot__text">
      <span class="games-hot__kicker">Hot now</span>
      <span class="games-hot__name">${r.game.name}</span>
      <span class="games-hot__count"><b>${String(r.now)}</b> playing right now</span>
    </span>
  </a>`;
}

/** A guest's card: a follow needs a person (U2). */
export const signInCard = (): Html =>
  html`<div class="games-signin">
    <p><b>Follow games you like</b><br />Sign in to hear when they get hot here.</p>
    <a class="canccu-button canccu-button--primary" href="${signInTo()}">Sign in</a>
  </div>`;

/** The confirmation after a follow from the search: how the person will hear it. */
export const followedNote = (name: string, here: boolean, event: string): Html =>
  html`<div class="canccu-notice canccu-notice--ok games-followed" role="status">
    <div class="canccu-notice__body">
      <p class="canccu-notice__title">You follow ${name}</p>
      <p>
        We'll send a push when many people start playing it at
        ${event}.${here ? "" : " It won't show in the lists until then."}
      </p>
    </div>
  </div>`;

/** A follow or unfollow Notify refused (the follow limit) or did not answer: nothing changed. */
export const notSavedNote = (name: string, on: boolean): Html =>
  html`<div class="canccu-notice canccu-notice--warn games-followed" role="alert">
    <div class="canccu-notice__body">
      <p class="canccu-notice__title">Couldn't ${on ? "follow" : "unfollow"} ${name}</p>
      <p>Nothing changed. Try again in a minute.</p>
    </div>
  </div>`;
