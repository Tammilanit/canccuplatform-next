/**
 * One game's page in the hub (#1267; plan-hub-games, the pack's sheets 02–04): the large picture
 * or its fallback, the count, who plays (members), the follow, the store button, the wiki link and
 * the crew's notes. The wiki link, the notes and the names are a member's only; a guest sees the
 * page without them (U2, U3), and never gets them in the page's HTML.
 */
import { clock, day, number } from "@lanstage/kit";
import { html, noteHtml } from "@lanstage/ui";
import type { Html, Slot } from "@lanstage/ui";
import type { Players } from "../person.js";
import type { Row, Today } from "./data.js";
import { PREFIX } from "./kit.js";
import type { MessageKey, Words } from "./messages.js";
import { ground } from "./pictures.js";
import { line, signInCard, star } from "./views.js";

/** The widest a cover and a tile are drawn (a PC's column, a foot card); 1.5× at most (L3). */
const COVER_WIDTH = 760;
const TILE_WIDTH = 220;

/** A store's button, whole, since Finnish inflects the store's name ("Steam-kaupassa"). */
const STORE_BUTTONS: Record<string, MessageKey> = {
  steam: "game.store_steam",
  xbox: "game.store_xbox",
  google_play: "game.store_google_play",
  epic: "game.store_epic",
  gog: "game.store_gog",
  battle_net: "game.store_battle_net",
  ubisoft: "game.store_ubisoft",
};

/** The cover: the picture (or its fallback), the hot badge, the name, the count and the facts. */
function cover(r: Row, hot: boolean, today: Today, w: Words): Html {
  const { t } = w;
  const facts = [
    today.peak > 0 ? t("game.peak", { n: today.peak }) : "",
    r.hours > 0 ? t("game.hours", { n: r.hours }) : "",
  ].filter(Boolean);
  const [count, playing, rightNow] = [
    number(r.now, w.lang),
    t("game.playing"),
    t("game.right_now"),
  ];
  return html`<div class="games-cover">
    ${ground(r.game, COVER_WIDTH, "games-cover")}
    ${hot ? html`<span class="games-badge">${t("hot.badge")}</span>` : ""}
    <div class="games-cover__text">
      <h1 class="games-cover__name">${r.game.name}</h1>
      <div class="games-cover__foot">
        ${
          r.now > 0
            ? html`<p class="games-count">
                <b>${count}</b><span>${playing}<br />${rightNow}</span>
              </p>`
            : html`<p class="games-cover__quiet">${line(r, w)}</p>`
        }
        ${
          facts.length === 0
            ? ""
            : html`<p class="games-cover__facts">
                ${facts.map((f, i) => html`${i > 0 ? html`<br />` : ""}${f}`)}
              </p>`
        }
      </div>
    </div>
  </div>`;
}

/** "Players today" as bars, the hour going on last and marked; an SVG, since the page's CSP
 * takes no style attributes. */
function todayBars(today: Today, { t, lang }: Words): Html {
  const top = Math.max(1, today.peak);
  const w = 100 / today.hours.length;
  const bars = today.hours.map((n, i) => {
    const h = n === 0 ? 1.5 : Math.max(4, (n / top) * 56);
    const now = i === today.hours.length - 1;
    return html`<rect
      class="${now ? "games-today__now" : "games-today__bar"}"
      x="${(i * w + w * 0.15).toFixed(2)}"
      y="${(60 - h).toFixed(2)}"
      width="${(w * 0.7).toFixed(2)}"
      height="${h.toFixed(2)}"
      rx="1"
    />`;
  });
  return html`<section class="games-card games-today" aria-labelledby="games-today-title">
    <h2 class="games-card__title" id="games-today-title">${t("game.today_title")}</h2>
    <svg
      class="games-today__chart"
      viewBox="0 0 100 60"
      preserveAspectRatio="none"
      role="img"
      aria-label="${t("game.today_label", {
        n: today.hours.length,
        list: today.hours.map((n) => number(n, lang)).join(", "),
      })}"
    >
      ${bars}
    </svg>
  </section>`;
}

/** At the foot on a computer (sheet 03): the event's other most played games, counts only. */
function moreGames(rows: Row[], w: Words): Slot {
  if (rows.length === 0) return "";
  return html`<section class="games-card games-more-games" aria-labelledby="games-more-title">
    <h2 class="games-card__title" id="games-more-title">${w.t("game.more_title")}</h2>
    <ul class="lanstage-grid lanstage-grid--small">
      ${rows.map(
        (r) =>
          html`<li>
            <a class="games-tile" href="${PREFIX}${r.game.id}">
              <span class="games-tile__art">${ground(r.game, TILE_WIDTH, "games-tile")}</span>
              <b>${r.game.name}</b><small>${line(r, w)}</small>
            </a>
          </li>`,
      )}
    </ul>
  </section>`;
}

function players(p: Players | null, { t }: Words): Slot {
  if (p === null || p.names.length === 0) return "";
  const more = p.count - p.names.length;
  return html`<section class="games-card games-players" aria-labelledby="games-players-title">
    <h2 class="games-card__title" id="games-players-title">${t("game.players_title")}</h2>
    <ul class="games-players__names">
      ${p.names.map((n) => html`<li>${n}</li>`)}
      ${
        more > 0
          ? html`<li class="games-players__more">${t("game.players_more", { n: more })}</li>`
          : ""
      }
    </ul>
  </section>`;
}

function links(r: Row, member: boolean, { t }: Words): Slot {
  const store = r.game.store_links[0];
  const wiki = member ? r.game.wiki : null;
  if (store === undefined && wiki === null) return "";
  return html`<div class="games-links">
    ${
      store === undefined
        ? ""
        : html`<a
            class="lanstage-button lanstage-button--primary lanstage-button--block"
            href="${store.url}"
            target="_blank"
            rel="noopener noreferrer"
            >${t(STORE_BUTTONS[store.store] ?? "game.store_other")} ↗</a
          >`
    }
    ${
      wiki === null
        ? ""
        : html`<a
              class="lanstage-button lanstage-button--secondary lanstage-button--block"
              href="${wiki.url}"
              target="_blank"
              rel="noopener noreferrer"
              >${wiki.source === "main" ? t("game.wiki_main") : t("game.wiki_game", { name: r.game.name })}
              ↗</a
            >${wiki.lan ? html`<p class="games-links__lan">${t("game.wiki_lan")}</p>` : ""}`
    }
  </div>`;
}

export interface Note {
  note: string;
  updated_at: string;
}

function notes(note: Note | null, zone: string, { t, lang }: Words): Slot {
  if (note === null || note.note.trim() === "") return "";
  const at = new Date(note.updated_at);
  return html`<section class="games-notes" aria-labelledby="games-notes-title">
    <p class="games-notes__head">
      <span class="games-notes__title" id="games-notes-title">${t("game.notes_title")}</span
      ><span class="games-notes__tag">${t("game.notes_tag")}</span>
    </p>
    <div class="games-notes__body">${noteHtml(note.note)}</div>
    <p class="games-notes__foot">
      ${t("game.notes_foot", { day: day(at, zone, lang), time: clock(at, zone, lang) })}
    </p>
  </section>`;
}

export function gamePage(o: {
  row: Row;
  hot: boolean;
  today: Today;
  more: Row[];
  member: boolean;
  signedIn: boolean;
  followed: boolean | null;
  players: Players | null;
  note: Note | null;
  zone: string;
  moved: boolean;
  words: Words;
}): Html {
  const r = o.row;
  const w = o.words;
  const follow = o.signedIn
    ? o.followed === null
      ? ""
      : html`<div class="games-follow${o.followed ? " games-follow--on" : ""}">
          ${star(r.game, o.followed, w, "?back=game")}
          <p>
            <b>${w.t(o.followed ? "game.following" : "game.follow")}</b><br /><small
              >${w.t("game.follow_note")}</small
            >
          </p>
        </div>`
    : signInCard(w, `${PREFIX}${r.game.id}`);
  return html`${
      o.moved
        ? html`<p class="lanstage-notice lanstage-notice--info games-moved" role="status">
            ${w.t("game.moved", { name: r.game.name })}
          </p>`
        : ""
    }
    <div class="games-game">
      <div class="games-game__main">${cover(r, o.hot, o.today, w)}${links(r, o.member, w)}</div>
      <div class="games-game__side">
        ${follow}${todayBars(o.today, w)}${o.member ? players(o.players, w) : ""}${
          o.member ? notes(o.note, o.zone, w) : ""
        }
      </div>
      ${moreGames(o.more, w)}
    </div>`;
}
