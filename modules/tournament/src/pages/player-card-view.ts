/** A player card (mockup 08 part 3): the portrait photo or the avatar, the nickname, badges, points, best result. */
import { html } from "@canccu/ui";
import type { Html } from "@canccu/ui";
import type { PlayerCard } from "../player-card.js";

const ORDINAL = ["", "1st", "2nd", "3rd"];
export const place = (n: number) => ORDINAL[n] ?? `${String(n)}th`;

export function playerCardView(card: PlayerCard, photoUrl: string | null, big = false): Html {
  const initial = Array.from(card.name.trim())[0]?.toUpperCase() ?? "?";
  return html`<article class="trn-pcard${big ? " trn-pcard--big" : ""}" aria-label="${card.name}">
    ${
      photoUrl === null
        ? html`<span class="trn-pcard__avatar" aria-hidden="true">${initial}</span>`
        : html`<img class="trn-pcard__photo" src="${photoUrl}" alt="${card.name}" />`
    }
    <h3 class="trn-pcard__name">${card.name}</h3>
    ${
      card.badges.length === 0
        ? ""
        : html`<ul class="trn-pcard__badges">
            ${card.badges.map((b) => html`<li class="trn-tag">${b}</li>`)}
          </ul>`
    }
    <p class="trn-pcard__stat">${String(card.points)} ${card.points === 1 ? "point" : "points"}</p>
    ${card.best === null ? "" : html`<p class="trn-hint">Best: ${place(card.best.place)} · ${card.best.session}</p>`}
  </article>`;
}
