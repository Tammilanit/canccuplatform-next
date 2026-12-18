/**
 * The Games page's panels (#1266, mockup plan-organiser-games): Main games, Most played here and
 * Ignored. Games are found only on Discord's list: nothing here takes a typed name. Each action
 * shows only to whoever holds its right (a crew preset sees a narrow page).
 */
import { attrs, emptyState, html, icon, notice } from "@canccu/ui";
import type { Html, Slot } from "@canccu/ui";
import type { Game } from "../model.js";
import { mainLine, playedLine, whenLabel } from "./crew-data.js";
import type { IgnoredRow, Played, Row } from "./crew-data.js";
import { PREFIX } from "./crew-kit.js";
import type { Can } from "./crew-kit.js";

const CREW = `${PREFIX}crew`;
const gamePath = (id: string, tail = "") => `${CREW}/games/${encodeURIComponent(id)}${tail}`;

/** The letter tile: only for a game with no art at all (a listed game not entered here). */
const letterTile = (name: string): Html =>
  html`<span
    class="gms-icon gms-icon--none"
    data-initial="${name.slice(0, 1)}"
    aria-hidden="true"
  ></span>`;

/**
 * A game's picture in a list: the art order's square icon (L3), else its large picture cut to the
 * square (an uploaded cover, or a game whose sources gave no icon), else the letter tile.
 */
export function gameIcon(g: Game): Html {
  const pic = g.art.icon ?? g.art.cover;
  return pic === null
    ? letterTile(g.name)
    : html`<img class="gms-icon" src="${pic.url}" alt="" width="40" height="40" />`;
}

/** One button in its own form. */
export const press = (
  action: string,
  label: Slot,
  o: { fields?: Record<string, string>; cls?: string; aria?: string } = {},
): Html =>
  html`<form method="post" action="${action}" class="gms-press">${Object.entries(
    o.fields ?? {},
  ).map(
    ([k, v]) => html`<input type="hidden" name="${k}" value="${v}" />`,
  )}<button${attrs({ type: "submit", class: o.cls ?? "canccu-button canccu-button--secondary canccu-button--sm", "aria-label": o.aria })}>${label}</button></form>`;

/** The search field over Discord's list (Add a game, Ignore a game): a plain GET. */
function searchForm(name: "add_q" | "ignore_q", label: string, value: string): Html {
  return html`<form method="get" action="${CREW}" class="gms-search" role="search">
    <label class="canccu-field__label" for="gms-${name}">${label}</label>
    <div class="canccu-inputgroup">
      <input
        class="canccu-input"
        id="gms-${name}"
        name="${name}"
        type="search"
        value="${value}"
        placeholder="Search Discord's list"
        maxlength="60"
        autocomplete="off"
      />
      <button class="canccu-button canccu-button--secondary" type="submit">Search</button>
    </div>
  </form>`;
}

function results(
  hits: { game: Game; row: Row | undefined }[],
  q: string,
  end: (g: Game, row: Row | undefined) => Slot,
  line: (g: Game, row: Row | undefined) => string,
): Slot {
  if (q === "") return "";
  if (hits.length === 0)
    return html`<p class="canccu-muted gms-none">Nothing on Discord's list matches "${q}".</p>`;
  return html`<ul class="canccu-list gms-results" aria-label="From Discord's list">
    ${hits.map(
      ({ game, row }) =>
        // The event's entry carries the art copies; the list's own game has none.
        html`<li class="canccu-list__row">
          ${gameIcon(row?.game ?? game)}<span class="canccu-list__main"
            ><span class="canccu-list__title">${game.name}</span
            ><span class="canccu-list__meta">${line(game, row)}</span></span
          ><span class="canccu-list__end">${end(game, row)}</span>
        </li>`,
    )}
  </ul>`;
}

const hereLine = (_g: Game, row: Row | undefined): string =>
  row === undefined || row.minutes <= 0 ? "Not played here yet" : playedLine(row);

export function mainGamesCard(
  p: Played,
  q: string,
  hits: { game: Game; row: Row | undefined }[],
): Html {
  const n = p.featured.length;
  const rows = p.featured.map(
    (r, i) =>
      html`<li class="canccu-list__row gms-main__row" data-game="${r.game.id}">
        <span class="gms-grip" aria-hidden="true">⠿</span>
        <span class="gms-place canccu-num">${i + 1}</span>${gameIcon(r.game)}
        <span class="canccu-list__main"
          ><span class="canccu-list__title">${r.game.name}</span
          ><span class="canccu-list__meta">${mainLine(r)}</span></span
        >
        <span class="canccu-list__end gms-main__end">
          ${i > 0 ? press(`${CREW}/featured`, "↑", { fields: { op: "up", game_id: r.game.id }, cls: "canccu-button canccu-button--ghost canccu-button--icon", aria: `Move ${r.game.name} up` }) : ""}
          ${i < n - 1 ? press(`${CREW}/featured`, "↓", { fields: { op: "down", game_id: r.game.id }, cls: "canccu-button canccu-button--ghost canccu-button--icon", aria: `Move ${r.game.name} down` }) : ""}
          ${press(`${CREW}/featured`, icon("close"), { fields: { op: "remove", game_id: r.game.id }, cls: "canccu-button canccu-button--ghost canccu-button--icon", aria: `Remove ${r.game.name} from main games` })}
        </span>
      </li>`,
  );
  const list =
    n === 0
      ? emptyState({
          icon: "flag",
          title: "No main games yet",
          text: "Main games lead the hub and every game picker. Search Discord's list to add one.",
        })
      : html`<ol class="canccu-list gms-main" data-gms-order>
            ${rows}
          </ol>
          <form method="post" action="${CREW}/featured" class="gms-order" hidden>
            <input type="hidden" name="op" value="order" /><input
              type="hidden"
              name="order"
              value=""
            />
          </form>`;
  const add = results(
    hits,
    q,
    (g, row) =>
      row?.featured === true
        ? html`<span class="canccu-badge canccu-badge--plain">Already a main game</span>`
        : press(`${CREW}/featured`, "Add", { fields: { op: "add", game_id: g.id } }),
    (g, row) => (row?.featured === true ? "Already a main game" : hereLine(g, row)),
  );
  return html`<section class="canccu-card gms-panel" aria-labelledby="gms-main-title">
    <div class="gms-panel__head">
      <h2 class="canccu-card__title" id="gms-main-title">Main games</h2>
      <span class="canccu-muted canccu-small">${n === 1 ? "1 game" : `${n} games`}</span>
    </div>
    <p class="canccu-card__desc">First in the hub and in every game picker. Drag to order.</p>
    ${searchForm("add_q", "Add a game", q)}${add}${list}
    <p class="canccu-small canccu-muted">
      Any number of games. Cloning the event for its next edition keeps them.
    </p>
  </section>`;
}

function menu(r: Row, can: Can): Slot {
  const g = r.game;
  const items: Slot[] = [];
  if (can.moderate && !r.featured)
    items.push(press(`${CREW}/featured`, "Add to main games", { fields: { op: "add", game_id: g.id }, cls: "gms-menu__item" })); // prettier-ignore
  if (can.moderate)
    items.push(html`<a class="gms-menu__item" href="${gamePath(g.id, "/art")}">Change art</a>`);
  if (can.notes || can.moderate)
    items.push(html`<a class="gms-menu__item" href="${gamePath(g.id)}">Links and notes</a>`);
  if (can.moderate)
    items.push(html`<a class="gms-menu__item" href="${gamePath(g.id, "/merge")}">Merge</a>`);
  if (can.ignore)
    items.push(
      html`<a class="gms-menu__item gms-menu__item--danger" href="${gamePath(g.id, "/ignore")}"
        >Ignore</a
      >`,
    );
  if (items.length === 0) return "";
  return html`<details class="gms-menu">
    <summary
      class="canccu-button canccu-button--ghost canccu-button--icon"
      aria-label="Actions for ${g.name}"
    >
      ${icon("more")}
    </summary>
    <div class="gms-menu__list">${items}</div>
  </details>`;
}

export function mostPlayedCard(p: Played, can: Can, all: boolean, discordSetup: boolean): Html {
  const SHOWN = 20;
  const rows = all ? p.ranked : p.ranked.slice(0, SHOWN);
  const body =
    p.ranked.length === 0
      ? emptyState({
          icon: "users",
          title: "Nobody has played yet",
          text: "Games come from what people play on the event's Discord. The list fills by itself.",
          ...(discordSetup
            ? {
                action: html`<a class="canccu-button canccu-button--secondary" href="/bot/"
                  >Open Discord setup</a
                >`,
              }
            : {}),
        })
      : html`<ol class="canccu-list gms-played">
            ${rows.map(
              (r, i) =>
                html`<li class="canccu-list__row">
                  <span class="gms-place canccu-num">${i + 1}</span>${gameIcon(r.game)}
                  <span class="canccu-list__main"
                    ><span class="canccu-list__title">${r.game.name}</span
                    ><span class="canccu-list__meta">${playedLine(r)}</span></span
                  >
                  <span class="canccu-list__end"
                    >${r.featured ? html`<span class="canccu-badge canccu-badge--primary gms-badge">Main game</span>` : ""}${menu(r, can)}</span
                  >
                </li>`,
            )}
          </ol>
          ${!all && p.ranked.length > SHOWN ? html`<a class="gms-more" href="${CREW}?all=1">Show all ${p.ranked.length}</a>` : ""}`;
  const down = p.playedOk
    ? ""
    : notice({
        kind: "warn",
        title: "Play time can't be read right now",
        text: "The list stands in the catalogue's order until the Discord bot answers again.",
      });
  return html`<section class="canccu-card gms-panel" aria-labelledby="gms-played-title">
    <h2 class="canccu-card__title" id="gms-played-title">Most played here</h2>
    <p class="canccu-card__desc">Player-hours since the statistics started.</p>
    ${down}${body}
    <p class="canccu-small canccu-muted">Only games on Discord's list are counted here.</p>
  </section>`;
}

export function ignoredCard(
  rows: IgnoredRow[],
  zone: string,
  q: string,
  hits: { game: Game; row: Row | undefined }[],
): Html {
  const list =
    rows.length === 0
      ? html`<p class="canccu-muted gms-none">Nothing is ignored.</p>`
      : html`<ul class="canccu-list">
          ${rows.map(
            (r) =>
              html`<li class="canccu-list__row">
                ${r.game === null ? letterTile(r.name) : gameIcon(r.game)}
                <span class="canccu-list__main"
                  ><span class="canccu-list__title">${r.name}</span
                  ><span class="canccu-list__meta"
                    >${r.by === null ? "Ignored" : html`<span class="gms-wide">Ignored </span>by ${r.by}`}${r.at === null ? "" : ` · ${whenLabel(r.at, zone)}`}</span
                  ></span
                >
                <span class="canccu-list__end"
                  >${press(gamePath(r.id, "/unignore"), "Un-ignore")}</span
                >
              </li>`,
          )}
        </ul>`;
  const found = results(
    hits,
    q,
    (g) =>
      html`<a
        class="canccu-button canccu-button--secondary canccu-button--sm"
        href="${gamePath(g.id, "/ignore")}"
        >Ignore</a
      >`,
    hereLine,
  );
  return html`<section class="canccu-card gms-panel" aria-labelledby="gms-ignored-title">
    <h2 class="canccu-card__title" id="gms-ignored-title">Ignored</h2>
    <p class="canccu-card__desc">
      Not a game at this event: left out of every count, list and screen. Un-ignore brings back its
      hours.
    </p>
    ${list}${searchForm("ignore_q", "Ignore a game", q)}${found}
  </section>`;
}

/** The ask before an ignore (the pack's sheet 06, "Hide" there is Ignore). */
export function ignoreDialog(g: Game): Html {
  return html`<section class="canccu-card canccu-dialog" aria-labelledby="gms-ask">
    <h2 class="canccu-card__title" id="gms-ask">Ignore ${g.name}?</h2>
    <p>
      It leaves every count, list and screen, never gets hot, and doesn't come back when people play
      it. Followers keep their follow if you un-ignore it.
    </p>
    <div class="canccu-dialog__actions">
      <a class="canccu-button canccu-button--ghost" href="${CREW}">Cancel</a>
      ${press(gamePath(g.id, "/ignore"), "Ignore", { cls: "canccu-button canccu-button--danger" })}
    </div>
  </section>`;
}
