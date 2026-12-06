/**
 * The scoring page of one match (design section 7; mockups plan-scoring, 23 and 07): per person
 * the registration, the voice roster and the screenshots side by side, what each row means, and
 * the one decision a marked row waits for; awards on the row (⭐); Score ready, which waits for the
 * marked rows. After Score ready the page shows the result, its versions and, for the lead, the
 * correction with a reason (D7). Pure: the page gives it the API's answers.
 */
import { attrs, html } from "@canccu/ui";
import type { Html } from "@canccu/ui";
import { form } from "./kit.js";
import {
  draftsCard,
  op,
  ordinal,
  previewCard,
  resultCard,
  screensCard,
  suggestionsCard,
} from "./scoring-parts.js";
import type { SheetJson } from "./scoring-parts.js";

export interface RowJson {
  key: string;
  person: { user_id: string | null; name: string } | null;
  side_id: string | null;
  side_name: string;
  sources: { registered: boolean; voice: boolean | null; screenshot: boolean | null };
  screen_name: string | null;
  game_stats: Record<string, number>;
  state: string;
  note: string;
  status: "played" | "no_show" | "skip" | null;
  open: boolean;
  points: number | null;
  awards: { name: string; points: number }[];
}

export interface FullSheet extends SheetJson {
  rows: RowJson[];
  open: number;
  warnings: string[];
  award_types: { id: string; name: string; points: number }[];
  published: boolean;
}

const mark = (v: boolean | null, yes = "✓", what = "") =>
  v === null
    ? html`<span class="trn-sc__none" title="No ${what} for this match">–</span>`
    : v
      ? html`<span class="trn-sc__yes">${yes}</span>`
      : html`<span class="trn-sc__no">✗ missing</span>`;

const TONE: Record<string, string> = {
  agree: "ok",
  warning: "warn",
  possible: "possible",
  suspicious: "bad",
  crew_decides: "warn",
  no_show_suggested: "warn",
};
const STATUS: Record<string, string> = { played: "Played", no_show: "No-show", skip: "Left out" };

function awardForm(base: string, r: RowJson, types: FullSheet["award_types"]): Html {
  const id = `trn-aw-${r.key.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  return html`<details class="trn-sc__award">
    <summary
      class="canccu-button canccu-button--secondary canccu-button--sm"
      aria-label="Give ${r.person?.name ?? ""} an award"
    >
      ⭐
    </summary>
    <div class="trn-sc__awardbox">
      ${form(
        base,
        html`<input type="hidden" name="op" value="award" /><input
            type="hidden"
            name="key"
            value="${r.key}"
          />
          <label for="${id}-type">Award</label>
          <select id="${id}-type" name="award" class="canccu-input">
            ${types.map((t) => html`<option value="${t.id}">${t.name} (+${String(t.points)})</option>`)}
            <option value="">Other: name it below</option>
          </select>
          <label for="${id}-name">Name (for other)</label>
          <input id="${id}-name" name="name" class="canccu-input" maxlength="40" />
          <label for="${id}-points">Points (empty: the award's own)</label>
          <input
            id="${id}-points"
            name="points"
            type="number"
            min="-100"
            max="100"
            class="canccu-input"
          />
          <label for="${id}-reason">Note</label>
          <input id="${id}-reason" name="reason" class="canccu-input" maxlength="200" />
          <button class="canccu-button canccu-button--primary canccu-button--sm" type="submit">
            Add award
          </button>`,
      )}
      ${r.key.startsWith("e:") ? op(base, "Mark as no-show", { op: "row", key: r.key, status: "no_show" }, "ghost") : ""}
    </div>
  </details>`;
}

/** Link a screenshot name to one of the match's people: remembered for this game. */
function fixForm(base: string, r: RowJson, people: RowJson[]): Html {
  const id = `trn-fix-${r.key.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  const name = (r.screen_name ?? "").trim().toLowerCase();
  return html`<details class="trn-sc__award">
    <summary class="canccu-button canccu-button--secondary canccu-button--sm">Fix</summary>
    <div class="trn-sc__awardbox">
      ${
        name === ""
          ? ""
          : form(
              base,
              html`<input type="hidden" name="op" value="link" /><input
                  type="hidden"
                  name="name"
                  value="${name}"
                />
                <label for="${id}">“${r.screen_name ?? ""}” is</label>
                <select id="${id}" name="user" class="canccu-input">
                  ${people.map((p) => html`<option value="${p.person?.user_id ?? ""}">${p.person?.name ?? ""}</option>`)}
                </select>
                <button
                  class="canccu-button canccu-button--primary canccu-button--sm"
                  type="submit"
                >
                  Link the name
                </button>`,
            )
      }
      ${r.person === null ? "" : html`<div class="canccu-cluster">${op(base, "Played", { op: "row", key: r.key, status: "played" })}${op(base, "No-show", { op: "row", key: r.key, status: "no_show" })}</div>`}
    </div>
  </details>`;
}

function actions(base: string, r: RowJson, sheet: FullSheet, people: RowJson[]): Html {
  const decided = !r.open && r.state !== "agree" && r.state !== "warning";
  if (decided || (r.status !== null && r.status !== "played"))
    return html`<span class="trn-sc__decided">${STATUS[r.status ?? ""] ?? ""}</span
      >${op(base, "Change", { op: "row", key: r.key, status: "" }, "ghost")}${r.status === "played" && r.person !== null ? awardForm(base, r, sheet.award_types) : ""}`;
  if (!r.open) return awardForm(base, r, sheet.award_types);
  if (r.state === "possible") {
    const teams = sheet.match.sides.some((s) => s.team_id !== null);
    return html`${form(
      base,
      html`<input type="hidden" name="op" value="row" /><input
          type="hidden"
          name="key"
          value="${r.key}"
        /><input type="hidden" name="status" value="played" />${
          teams
            ? html`<select
                name="side"
                class="canccu-input trn-sc__sidepick"
                aria-label="Their team"
              >
                ${sheet.match.sides.map((s) => html`<option value="${s.side_id}">${s.name}</option>`)}
              </select>`
            : ""
        }<button class="canccu-button canccu-button--primary canccu-button--sm" type="submit">
          Score
        </button>`,
      "trn-press",
    )}${op(base, "Skip", { op: "row", key: r.key, status: "skip" })}`;
  }
  if (r.state === "suspicious")
    return html`${r.person === null ? "" : op(base, "Confirm", { op: "confirm", key: r.key, name: (r.screen_name ?? "").trim().toLowerCase(), user: r.person.user_id ?? "" }, "primary")}${fixForm(base, r, people)}${r.person === null ? op(base, "Skip", { op: "row", key: r.key, status: "skip" }) : ""}`;
  return html`${op(base, "Played", { op: "row", key: r.key, status: "played" }, "primary")}${op(base, "No-show", { op: "row", key: r.key, status: "no_show" })}`;
}

function row(base: string, r: RowJson, sheet: FullSheet, people: RowJson[]): Html {
  const stats = Object.entries(r.game_stats)
    .map(([k, v]) => `${String(v)} ${k}`)
    .join(" · ");
  const tone = r.open
    ? (TONE[r.state] ?? "warn")
    : r.state === "possible" || r.state === "suspicious"
      ? "done"
      : (TONE[r.state] ?? "ok");
  return html`<tr${attrs({ class: `trn-sc__row trn-sc__row--${tone}`, "data-open": r.open ? "true" : undefined })}>
    <th scope="row"><b>${r.person?.name ?? r.screen_name ?? ""}</b><small>${r.side_name === r.person?.name ? "" : r.side_name || "—"}</small></th>
    <td data-label="Registered">${mark(r.sources.registered)}</td>
    <td data-label="Voice">${mark(r.sources.voice, r.state === "possible" ? "✓ lobby" : "✓", "roster")}</td>
    <td data-label="Screenshot">${r.sources.screenshot === true ? html`${r.screen_name ?? ""}${stats === "" ? "" : html` · ${stats}`}` : mark(r.sources.screenshot, "✓", "screenshot")}</td>
    <td data-label="What it means" class="trn-sc__means">${r.note}${r.awards.map((a) => html` <span class="trn-sc__chip">⭐ ${a.name} ${a.points >= 0 ? "+" : ""}${String(a.points)}</span>`)}</td>
    <td class="trn-sc__acts">${actions(base, r, sheet, people)}</td>
  </tr>`;
}

/** The scoring page before Score ready. */
export function scoringBody(base: string, sheet: FullSheet, zone: string): Html {
  const people = sheet.rows.filter((r) => r.person?.user_id != null);
  const rowOf = (name: string) =>
    sheet.rows.find((r) => r.person !== null && (r.screen_name === name || r.person.name === name));
  const awards = sheet.rows.flatMap((r) => r.awards.map((a, i) => ({ r, a, i })));
  return html`<div class="trn-sc">
    <div class="trn-sc__main">
      ${sheet.warnings.length === 0 ? "" : html`<p class="canccu-notice canccu-notice--warn">${sheet.warnings.includes("no_roster") ? "No voice roster was taken: voice counts against nobody. " : ""}${sheet.warnings.includes("no_screenshot") ? "No screenshot is read yet: add one, or score by hand." : ""}</p>`}
      <div class="trn-sc__top canccu-grid">
        ${screensCard(base, sheet)}${draftsCard(base, sheet, zone)}${resultCard(base, sheet)}
      </div>
      <section class="canccu-card trn-sc__card" aria-labelledby="trn-sc-people">
        <h2 class="trn-sc__h" id="trn-sc-people">Who played</h2>
        <table class="trn-sc__table">
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Registered</th>
              <th scope="col">Voice at Lock</th>
              <th scope="col">Screenshot</th>
              <th scope="col">What it means</th>
              <th scope="col"><span class="trn-sr">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            ${sheet.rows.map((r) => row(base, r, sheet, people))}
          </tbody>
        </table>
        ${awards.length === 0 ? "" : html`<p class="trn-sc__sub">Awards: ${awards.map(({ r, a }) => html`<span class="trn-sc__chip">⭐ ${a.name} · ${r.person?.name ?? ""}</span>`)} ${op(base, "Remove the last award", { op: "unaward" }, "ghost")}</p>`}
      </section>
      <div class="trn-sc__more canccu-grid">
        ${suggestionsCard(base, sheet, rowOf)}${previewCard(sheet)}
        <section class="trn-sc__notes">
          <h2 class="trn-sc__h">Notes for the reader</h2>
          <p>
            Possible: someone in the lobby who did not register. Scoring them registers them; Skip
            leaves them out.
          </p>
          <p>
            Suspicious: the sources disagree or the reader is unsure. It is never filled in
            silently; Confirm or Fix settles it.
          </p>
          <p>
            A no-show (registered, not in the lobby, not in the screenshots) is suggested here and
            set only by you.
          </p>
          <p>In-game names are remembered per person and game once linked.</p>
        </section>
      </div>
      <div class="canccu-card trn-sc__ready">
        <div>
          <b>Score ready shows the reveal on the hall screen and updates the standings.</b>
          <small
            >${sheet.open === 0 ? "Every row is settled. A later change is a correction with a reason." : `It waits for the ${String(sheet.open)} marked ${sheet.open === 1 ? "row" : "rows"}. A later change is a correction with a reason.`}</small
          >
        </div>
        ${op(base, "Score ready", { op: "ready" }, "primary", { disabled: sheet.open > 0, cls: "canccu-button--lg" })}
      </div>
    </div>
  </div>`;
}

export interface ResultJson {
  rank: number | null;
  name: string;
  points: number;
  no_show?: boolean;
  people: { user_id: string | null; name: string }[];
  awards: { name: string; points: number }[];
}

/** After Score ready: the result, its versions, and the lead's correction (D7). */
export function publishedBody(
  base: string,
  results: ResultJson[],
  versions: { version: number; reason: string | null; by: { name: string }; at: string }[],
  lead: boolean,
): Html {
  const people = results.flatMap((r) =>
    r.people.filter((p) => p.user_id !== null).map((p) => ({ p, r })),
  );
  return html`<div class="trn-sc trn-sc--done">
    <div class="trn-sc__main">
      <p class="canccu-notice canccu-notice--ok">
        Scored. The reveal is on the hall screen and the standings are updated.
      </p>
      <section class="canccu-card trn-sc__card">
        <h2 class="trn-sc__h">The result</h2>
        <ol class="trn-sc__results">
          ${results.map((r) => html`<li><span class="trn-sc__place">${r.no_show === true ? "no-show" : r.rank === null ? "took part" : ordinal(r.rank)}</span><b>${r.name}</b> <span>${String(r.points)} ${r.points === 1 ? "pt" : "pts"}</span>${r.awards.map((a) => html` <span class="trn-sc__chip">⭐ ${a.name} +${String(a.points)}</span>`)}</li>`)}
        </ol>
      </section>
      ${
        lead && people.length > 0
          ? html`<section class="canccu-card trn-sc__card" aria-labelledby="trn-sc-fix">
              <h2 class="trn-sc__h" id="trn-sc-fix">Correct the result</h2>
              ${form(
                base,
                html`<input type="hidden" name="op" value="correct" />
                  <label for="trn-sc-who">Player</label>
                  <select id="trn-sc-who" name="user" class="canccu-input">
                    ${people.map(({ p }) => html`<option value="${p.user_id ?? ""}">${p.name}</option>`)}
                  </select>
                  <label for="trn-sc-rank">Now</label>
                  <select id="trn-sc-rank" name="rank" class="canccu-input">
                    <option value="">took part</option>
                    ${results.map((_r, i) => html`<option value="${String(i + 1)}">${ordinal(i + 1)}</option>`)}
                    <option value="no_show">no-show</option>
                  </select>
                  <label for="trn-sc-why">Reason (shown with the result)</label>
                  <input
                    id="trn-sc-why"
                    name="reason"
                    class="canccu-input"
                    required
                    minlength="3"
                    maxlength="300"
                  />
                  <button class="canccu-button canccu-button--primary" type="submit">
                    Save the correction
                  </button>`,
              )}
            </section>`
          : ""
      }
    </div>
    <aside class="trn-sc__aside">
      <section class="canccu-card trn-sc__card">
        <h2 class="trn-sc__h">Versions</h2>
        <ol class="trn-sc__versions">
          ${versions.map((v) => html`<li><b>${v.version === 1 ? "Score ready" : `Correction ${String(v.version - 1)}`}</b> · ${v.by.name}${v.reason === null ? "" : html`<small>${v.reason}</small>`}</li>`)}
        </ol>
      </section>
    </aside>
  </div>`;
}
