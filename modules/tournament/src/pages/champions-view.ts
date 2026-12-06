/**
 * The champions page (mockup 14, part 3): a hero for the champion with the winner's photo, the
 * final's ranking, the awards given, and each session's winners. A hero and ranked lists, never a
 * grid of cards. Pure: the page gives it what it read.
 */
import { dayLabel, html } from "@canccu/ui";
import type { Html } from "@canccu/ui";

export interface Champions {
  tournament: string;
  /** The final's ranking, best first; null when it has not been played. */
  ranking: { rank: number; name: string }[] | null;
  /** The champion's season: points and wins, when the standings have them. */
  season: { points: number; wins: number } | null;
  awards: { award: string; person: string; session: string }[];
  photos: { slot: string; url: string }[];
  sessions: { name: string; starts_at: string; winners: string[] }[];
}

const ORDINAL = ["", "1st", "2nd", "3rd"];
const ordinal = (n: number) => ORDINAL[n] ?? `${String(n)}th`;

export function championsView(c: Champions, zone: string): Html {
  const photo = (slot: string) => c.photos.find((p) => p.slot === slot);
  const winner = c.ranking?.[0];
  const hero =
    c.ranking === null || winner === undefined
      ? html`<p class="trn-hint">The final has not been played yet.</p>`
      : html`<section class="trn-hero" aria-label="Champion">
            ${photo("winner") === undefined ? html`<span class="trn-hero__photo trn-hero__photo--none" aria-hidden="true">Winner photo</span>` : html`<img class="trn-hero__photo" src="${photo("winner")?.url ?? ""}" alt="${winner.name}" />`}
            <p class="trn-hero__kicker">Champion</p>
            <h2 class="trn-hero__name">${winner.name}</h2>
            <p class="trn-hero__meta">
              ${c.tournament}${c.season === null ? "" : ` · ${String(c.season.points)} points · ${String(c.season.wins)} ${c.season.wins === 1 ? "win" : "wins"}`}
            </p>
          </section>
          <section aria-label="Final ranking">
            <h2 class="trn-day__title">Final ranking</h2>
            <ol class="trn-ranking">
              ${c.ranking.slice(1).map((r) => html`<li><span class="trn-ranking__place">${ordinal(r.rank)}</span><span class="trn-ranking__name">${r.name}</span>${photo(r.rank === 2 ? "second" : r.rank === 3 ? "third" : "") === undefined ? "" : html`<img class="trn-ranking__photo" src="${photo(r.rank === 2 ? "second" : "third")?.url ?? ""}" alt="${r.name}" />`}</li>`)}
            </ol>
          </section>
          ${photo("moment") === undefined ? "" : html`<img class="trn-moment" src="${photo("moment")?.url ?? ""}" alt="The final's moment" />`}`;
  return html`<a class="trn-backlink" href="/tournament/">‹ Tournament</a>
    ${hero}
    ${
      c.awards.length === 0
        ? ""
        : html`<section aria-label="Awards">
            <h2 class="trn-day__title">Awards</h2>
            <ul class="trn-awards">
              ${c.awards.map((a) => html`<li><b>⭐ ${a.award}</b> <span>${a.person} · ${a.session}</span></li>`)}
            </ul>
          </section>`
    }
    <section aria-label="Session winners">
      <h2 class="trn-day__title">Session winners</h2>
      ${
        c.sessions.length === 0
          ? html`<p class="trn-hint">No session is finished yet.</p>`
          : html`<ul class="trn-ranking">
              ${c.sessions.map((x) => html`<li><span class="trn-ranking__place">${dayLabel(x.starts_at, zone)}</span><span class="trn-ranking__name">${x.name}</span><span class="trn-hint">${x.winners.join(", ") || "nobody yet"}</span></li>`)}
            </ul>`
      }
    </section>`;
}
