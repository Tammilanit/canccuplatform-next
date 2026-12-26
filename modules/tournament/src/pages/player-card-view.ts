/**
 * The player card (mockup 08 part 3, D24): a coloured band with the name, a round avatar or the
 * portrait photo over it, the nickname, badges, season points and best result. One component for
 * the finalists' section, the champions' hero (`hero`) and, later, the venue screen (#948).
 */
import { html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { PlayerCard } from "../player-card.js";
import { english, placeIn } from "./messages.js";
import type { Translate } from "./messages.js";

/** The band colours come from the theme's palette, one per finalist, so a row of cards is lively in any theme. */
const ACCENTS = 4;

export interface CardOptions {
  /** The index of the card in its row: picks the band's accent. */
  index?: number;
  /** The champions' hero: the picture fills a left column, the info sits in a right one (mockup 14 part 3). */
  hero?: { kicker: string; after: Html };
}

function picture(card: PlayerCard, photoUrl: string | null): Html {
  const initial = Array.from(card.name.trim())[0]?.toUpperCase() ?? "?";
  return photoUrl === null
    ? html`<span class="trn-pcard__avatar" aria-hidden="true">${initial}</span>`
    : html`<img class="trn-pcard__photo" src="${photoUrl}" alt="${card.name}" />`;
}

/** A badge in the page's language. The card's data keeps cardOf's English for the screens and
 * the API (contracts/tournament.md), so a visitor's page reads it back by its form (#1604). */
export function badgeIn(badge: string, t: Translate): string {
  const n = /^(Podium|Win streak) ×(\d+)$/.exec(badge);
  if (n !== null) {
    const word = t(n[1] === "Podium" ? "card.badge_podium" : "card.badge_streak");
    return `${word} ×${n[2] ?? ""}`;
  }
  if (badge === "Podium") return t("card.badge_podium");
  return badge === "First win" ? t("card.badge_first_win") : badge;
}

function info(card: PlayerCard, t: Translate): Html {
  return html`<h3 class="trn-pcard__name">${card.name}</h3>
    ${card.motto === undefined || card.motto === "" ? "" : html`<p class="trn-pcard__motto">“${card.motto}”</p>`}
    ${
      card.badges.length === 0
        ? ""
        : html`<ul class="trn-pcard__badges">
            ${card.badges.map((b) => html`<li class="trn-pcard__badge">${badgeIn(b, t)}</li>`)}
          </ul>`
    }
    <div class="trn-pcard__foot">
      <p class="trn-pcard__points">
        <strong class="trn-pcard__big">${String(card.points)}</strong>
        <span>${t("card.points")}</span>
      </p>
      ${
        card.best === null
          ? ""
          : html`<p class="trn-pcard__best">
              <strong class="trn-pcard__place">${placeIn(card.best.place, t.lang)}</strong>
              <span>${card.best.session}</span>
            </p>`
      }
    </div>`;
}

export function playerCardView(
  card: PlayerCard,
  photoUrl: string | null,
  o: CardOptions = {},
  t: Translate = english,
): Html {
  if (o.hero !== undefined) {
    return html`<article class="trn-pcard trn-pcard--hero" aria-label="${card.name}">
      <div class="trn-pcard__pic">${picture(card, photoUrl)}</div>
      <div class="trn-pcard__info">
        <p class="trn-hero__kicker">${o.hero.kicker}</p>
        ${info(card, t)}${o.hero.after}
      </div>
    </article>`;
  }
  const accent = `trn-pcard trn-pcard--a${String((o.index ?? 0) % ACCENTS)}`;
  return html`<article class="${accent}" aria-label="${card.name}">
    <header class="trn-pcard__band"><span class="trn-pcard__full">${card.name}</span></header>
    <div class="trn-pcard__pic">${picture(card, photoUrl)}</div>
    <div class="trn-pcard__info">${info(card, t)}</div>
  </article>`;
}
