/**
 * After Score ready (mockup 07, right): the result by place, the lead's correction box and the
 * versions as the history. Pure: the page gives it the API's answers.
 */
import { html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { PREFIX, form } from "./kit.js";
import { ordinal } from "./scoring-parts.js";
import type { FullSheet } from "./scoring-views.js";

export interface ResultJson {
  rank: number | null;
  name: string;
  /** None on a bracket match's own result: the points come at the bracket's end. */
  points?: number;
  no_show?: boolean;
  people: { user_id: string | null; name: string }[];
  awards: { name: string; points: number }[];
}

export interface VersionJson {
  version: number;
  results?: ResultJson[];
  reason: string | null;
  by: { name: string };
  at: string;
}

const placeOf = (r: ResultJson): string =>
  r.no_show === true ? "no-show" : r.rank === null ? "took part" : ordinal(r.rank);

/** 1st first; took part and no-show after the places, in the order the API gave them. */
const sortOrder = (r: ResultJson): number =>
  r.no_show === true ? Number.MAX_SAFE_INTEGER : (r.rank ?? Number.MAX_SAFE_INTEGER - 1);

const byPlace = (results: ResultJson[]): ResultJson[] =>
  results
    .map((r, i) => ({ r, i }))
    .sort((a, b) => sortOrder(a.r) - sortOrder(b.r) || a.i - b.i)
    .map(({ r }) => r);

const placesOf = (results: ResultJson[]): Map<string, { name: string; place: string }> =>
  new Map(
    results.flatMap((r) =>
      r.people
        .filter((p) => p.user_id !== null)
        .map((p) => [p.user_id ?? "", { name: p.name, place: placeOf(r) }] as const),
    ),
  );

/** "Player 9 took part → 1st" for each person whose place differs from the version before. */
const changes = (before: ResultJson[] | undefined, after: ResultJson[] | undefined): string[] => {
  const was = placesOf(before ?? []);
  return [...placesOf(after ?? [])].flatMap(([id, now]) => {
    const old = was.get(id);
    return old === undefined || old.place === now.place
      ? []
      : [`${now.name} ${old.place} → ${now.place}`];
  });
};

/**
 * A bracket match's own result while its bracket runs (#1253): the session's results, with their
 * points, come only at the bracket's end (settle.ts), so the match shows its winner and awards.
 */
export function matchResults(sheet: FullSheet): ResultJson[] {
  const { sides, winner } = sheet.match;
  return [...sides]
    .sort((a, b) => Number(b.side_id === winner) - Number(a.side_id === winner))
    .map((side) => ({
      rank: winner === null ? null : side.side_id === winner ? 1 : 2,
      name: side.name,
      people: [],
      awards: sheet.rows.filter((r) => r.side_id === side.side_id).flatMap((r) => r.awards),
    }));
}

const pointsOf = (points: number): string => `${String(points)} ${points === 1 ? "pt" : "pts"}`;

const clock = (at: string): string => at.slice(11, 16);

function history(versions: VersionJson[]): Html {
  const lines = versions.map((v, i) => {
    const moved = v.version === 1 ? [] : changes(versions[i - 1]?.results, v.results);
    const what =
      v.version === 1 ? "Score ready" : `Corrected: ${moved.join("; ") || "no place changed"}`;
    return html`<li>
      <b>${clock(v.at)} · ${what}</b
      ><small>${v.by.name}${v.reason === null ? "" : html` · ${v.reason}`}</small>
    </li>`;
  });
  return html`<ol class="trn-sc__versions">
    ${lines.reverse()}
  </ol>`;
}

function correctionBox(base: string, sessionName: string, results: ResultJson[]): Html {
  const people = results.flatMap((r) =>
    r.people.filter((p) => p.user_id !== null).map((p) => ({ p, r })),
  );
  return html`<section class="lanstage-card trn-sc__card trn-sc__fix" aria-labelledby="trn-sc-fix">
    <h2 class="trn-sc__h" id="trn-sc-fix">Correct ${sessionName}</h2>
    ${form(
      base,
      html`<input type="hidden" name="op" value="correct" />
        <label for="trn-sc-who">Player, and the place now</label>
        <select id="trn-sc-who" name="user" class="lanstage-input">
          ${people.map(({ p, r }) => html`<option value="${p.user_id ?? ""}">${p.name} · now ${placeOf(r)}</option>`)}
        </select>
        <label for="trn-sc-rank">Change to:</label>
        <select id="trn-sc-rank" name="rank" class="lanstage-input">
          ${results.map((_r, i) => html`<option value="${String(i + 1)}">${ordinal(i + 1)}</option>`)}
          <option value="">took part</option>
          <option value="no_show">no-show</option>
        </select>
        <label for="trn-sc-why">Reason (shown to the players)</label>
        <input
          id="trn-sc-why"
          name="reason"
          class="lanstage-input"
          required
          minlength="3"
          maxlength="300"
        />
        <div class="trn-sc__fixrow">
          <button class="lanstage-button lanstage-button--primary" type="submit">
            Save the correction
          </button>
          <a class="lanstage-button lanstage-button--secondary" href="${PREFIX}${base}">Cancel</a>
        </div>`,
    )}
  </section>`;
}

export function publishedBody(
  base: string,
  results: ResultJson[],
  versions: VersionJson[],
  o: { lead: boolean; sessionName: string; correcting: boolean; bracketRuns?: boolean },
): Html {
  const canFix = o.lead && results.some((r) => r.people.some((p) => p.user_id !== null));
  return html`<div class="trn-sc trn-sc--done">
    <div class="trn-sc__main">
      <p class="lanstage-notice lanstage-notice--ok">
        ${o.bracketRuns === true ? "Scored. The reveal is on the hall screen; the standings move when the bracket ends." : "Scored. The reveal is on the hall screen and the standings are updated."}
      </p>
      <section class="lanstage-card trn-sc__card">
        <h2 class="trn-sc__h">The result</h2>
        <ol class="trn-sc__results">
          ${byPlace(results).map((r) => html`<li><span class="trn-sc__place">${placeOf(r)}</span><b>${r.name}</b>${r.points === undefined ? "" : html` <span>${pointsOf(r.points)}</span>`}${r.awards.map((a) => html` <span class="trn-sc__chip">⭐ ${a.name} +${String(a.points)}</span>`)}</li>`)}
        </ol>
        ${canFix && !o.correcting ? html`<p><a class="lanstage-button lanstage-button--secondary" href="${PREFIX}${base}?correct=1#trn-sc-fix">Correct the result</a></p>` : ""}
      </section>
      ${canFix && o.correcting ? correctionBox(base, o.sessionName, results) : ""}
    </div>
    ${
      // A bracket match has no session versions before the bracket ends: no empty History.
      versions.length === 0
        ? ""
        : html`<aside class="trn-sc__aside">
            <section class="lanstage-card trn-sc__card">
              <h2 class="trn-sc__h">History</h2>
              ${history(versions)}
            </section>
          </aside>`
    }
  </div>`;
}
