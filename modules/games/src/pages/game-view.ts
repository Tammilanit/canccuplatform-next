/**
 * One game's page in the hub (#1267; plan-hub-games, the pack's sheets 02–04): the large picture
 * or its fallback, the count, who plays (members), the follow, the store button, the wiki link and
 * the crew's notes. The wiki link, the notes and the names are a member's only; a guest sees the
 * page without them (U2, U3), and never gets them in the page's HTML.
 */
import { fitsWidth } from "@canccu/kit/art";
import { dayLabel, html, noteHtml, timeLabel } from "@canccu/ui";
import type { Html, Slot } from "@canccu/ui";
import type { Players } from "../person.js";
import type { Row } from "./data.js";
import { line, signInCard, star } from "./views.js";

/** The widest the hero is drawn (a PC's column); a picture is used only within 1.5× (L3). */
const HERO_WIDTH = 720;

const STORE_NAMES: Record<string, string> = {
  steam: "the Steam store",
  xbox: "the Xbox store",
  google_play: "Google Play",
  epic: "the Epic store",
  gog: "GOG",
  battle_net: "Battle.net",
  ubisoft: "the Ubisoft store",
};

/** The large picture when it holds up, else the theme-tinted blur with the icon at its real size. */
function hero(r: Row): Html {
  const { cover, icon } = r.game.art;
  if (cover !== null && fitsWidth(cover.width, HERO_WIDTH))
    return html`<div class="games-hero">
      <img class="games-hero__cover" src="${cover.url}" alt="" />
    </div>`;
  const ground = cover ?? icon;
  return html`<div class="games-hero games-hero--small" aria-hidden="true">
    ${ground === null ? "" : html`<img class="games-hero__blur" src="${ground.url}" alt="" />`}
    ${
      icon === null
        ? ""
        : html`<img
            class="games-hero__icon"
            src="${icon.url}"
            width="${String(icon.width)}"
            height="${String(icon.height)}"
            alt=""
          />`
    }
  </div>`;
}

function players(p: Players | null): Slot {
  if (p === null || p.names.length === 0) return "";
  const more = p.count - p.names.length;
  return html`<section class="games-players" aria-labelledby="games-players-title">
    <h2 class="games-section__title" id="games-players-title">Playing now</h2>
    <ul class="games-players__names">
      ${p.names.map((n) => html`<li>${n}</li>`)}
      ${more > 0 ? html`<li class="games-players__more">and ${String(more)} more</li>` : ""}
    </ul>
  </section>`;
}

function links(r: Row, member: boolean): Slot {
  const store = r.game.store_links[0];
  const wiki = member ? r.game.wiki : null;
  if (store === undefined && wiki === null) return "";
  return html`<div class="games-links">
    ${
      store === undefined
        ? ""
        : html`<a
            class="canccu-button canccu-button--primary canccu-button--block"
            href="${store.url}"
            target="_blank"
            rel="noopener noreferrer"
            >Open in ${STORE_NAMES[store.store] ?? "the store"} ↗</a
          >`
    }
    ${
      wiki === null
        ? ""
        : html`<a
              class="canccu-button canccu-button--secondary canccu-button--block"
              href="${wiki.url}"
              target="_blank"
              rel="noopener noreferrer"
              >${wiki.source === "main" ? "Our wiki" : `Wiki page for ${r.game.name}`} ↗</a
            >${wiki.lan ? html`<p class="games-links__lan">Opens on the event's LAN</p>` : ""}`
    }
  </div>`;
}

export interface Note {
  note: string;
  updated_at: string;
}

function notes(note: Note | null, zone: string): Slot {
  if (note === null || note.note.trim() === "") return "";
  return html`<section class="games-notes" aria-labelledby="games-notes-title">
    <p class="games-notes__head">
      <span class="games-notes__title" id="games-notes-title">Notes from the crew</span
      ><span class="games-notes__tag">Members only</span>
    </p>
    <div class="games-notes__body">${noteHtml(note.note)}</div>
    <p class="games-notes__foot">
      Updated ${dayLabel(note.updated_at, zone)} ${timeLabel(note.updated_at, zone)}. Only signed-in
      members see this.
    </p>
  </section>`;
}

export function gamePage(o: {
  row: Row;
  member: boolean;
  signedIn: boolean;
  followed: boolean | null;
  players: Players | null;
  note: Note | null;
  zone: string;
  moved: boolean;
}): Html {
  const r = o.row;
  const follow = o.signedIn
    ? o.followed === null
      ? ""
      : html`<div class="games-follow">
          ${star(r.game, o.followed, "?back=game")}
          <p>
            <b>${o.followed ? "Following" : "Follow"}</b><br />We'll tell you when it gets hot here.
          </p>
        </div>`
    : signInCard();
  return html`${
      o.moved
        ? html`<p class="canccu-notice canccu-notice--info games-moved" role="status">
            This game is now listed as ${r.game.name}. Your follow moved with it.
          </p>`
        : ""
    }
    <div class="games-game">
      <div class="games-game__main">
        ${hero(r)}
        <p class="games-game__count">${line(r)}</p>
        ${links(r, o.member)}
      </div>
      <div class="games-game__side">
        ${follow}${o.member ? players(o.players) : ""}${o.member ? notes(o.note, o.zone) : ""}
      </div>
    </div>`;
}
