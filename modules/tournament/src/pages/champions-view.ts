/**
 * The champions page (mockup 14, part 3): a hero for the champion with the winner's photo, the
 * final's ranking, the awards given, and each session's winners. A hero and ranked lists, never a
 * grid of cards. Pure: the page gives it what it read.
 */
import { day } from "@lanstage/kit";
import { html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { PlayerCard } from "../player-card.js";
import { placeIn } from "./messages.js";
import type { Translate } from "./messages.js";
import { playerCardView } from "./player-card-view.js";

export interface Champions {
  tournament: string;
  /** The final's ranking, best first; null when it has not been played. */
  ranking: { rank: number; name: string }[] | null;
  /** The champion's player card (mockup 08 part 3); null before the final is played. */
  card: PlayerCard | null;
  awards: { award: string; person: string; session: string }[];
  photos: { slot: string; url: string }[];
  sessions: { name: string; starts_at: string; winners: string[] }[];
}

export function championsView(c: Champions, zone: string, t: Translate): Html {
  const photo = (slot: string) => c.photos.find((p) => p.slot === slot);
  const winner = c.ranking?.[0];
  const hero =
    c.ranking === null || winner === undefined
      ? html`<p class="trn-hint">${t("champions.not_played")}</p>`
      : html`<section class="trn-hero" aria-label="${t("champions.champion")}">
            ${playerCardView(
              c.card ?? {
                user_id: null,
                name: winner.name,
                badges: [],
                marks: [],
                points: 0,
                best: null,
              },
              photo("winner")?.url ?? null,
              {
                hero: {
                  kicker: t("champions.kicker", { tournament: c.tournament }),
                  after: html`<section
                    class="trn-hero__rank"
                    aria-label="${t("champions.ranking")}"
                  >
                    <h2 class="trn-day__title">${t("champions.ranking")}</h2>
                    <ol class="trn-ranking">
                      ${c.ranking.slice(1).map((r) => html`<li><span class="trn-ranking__place">${placeIn(r.rank, t.lang)}</span><span class="trn-ranking__name">${r.name}</span>${photo(r.rank === 2 ? "second" : r.rank === 3 ? "third" : "") === undefined ? "" : html`<img class="trn-ranking__photo" src="${photo(r.rank === 2 ? "second" : "third")?.url ?? ""}" alt="${r.name}" />`}</li>`)}
                    </ol>
                  </section>`,
                },
              },
              t,
            )}
          </section>
          ${photo("moment") === undefined ? "" : html`<img class="trn-moment" src="${photo("moment")?.url ?? ""}" alt="${t("champions.moment")}" />`}`;
  return html`<a class="trn-backlink" href="/tournament/">${t("champions.back")}</a>
    ${hero}
    ${
      c.awards.length === 0
        ? ""
        : html`<section aria-label="${t("champions.awards")}">
            <h2 class="trn-day__title">${t("champions.awards")}</h2>
            <ul class="trn-awards">
              ${c.awards.map((a) => html`<li><b>⭐ ${a.award}</b> <span>${a.person} · ${a.session}</span></li>`)}
            </ul>
          </section>`
    }
    <section aria-label="${t("champions.winners")}">
      <h2 class="trn-day__title">${t("champions.winners")}</h2>
      ${
        c.sessions.length === 0
          ? html`<p class="trn-hint">${t("champions.none_finished")}</p>`
          : html`<ul class="trn-ranking">
              ${c.sessions.map((x) => html`<li><span class="trn-ranking__place">${day(new Date(x.starts_at), zone, t.lang)}</span><span class="trn-ranking__name">${x.name}</span><span class="trn-hint">${x.winners.join(", ") || t("champions.nobody")}</span></li>`)}
            </ul>`
      }
    </section>`;
}
