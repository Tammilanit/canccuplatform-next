/**
 * The scoring page's cards (mockups plan-scoring and 23): the screenshots with their merge, a
 * player's draft, the result by its mode (tap to place, a series' maps, solo rounds), the AI's
 * suggestions with their grounds and the live standings preview. Every control is a plain form
 * posting one operation to the page; nothing here counts until Score ready.
 */
import { attrs, html, icon } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { NotSent } from "../screen-register.js";
import { PREFIX, form } from "./kit.js";

export interface ScreenJson {
  id: string;
  source: "crew" | "player";
  state: "registering" | "draft" | "saved" | "discarded";
  uploaded_by: { user_id: string | null; name: string };
  created_at: string;
  read: { players: unknown[]; teams: unknown[] } | null;
  merged: boolean;
  leads: boolean;
  url: string;
}

export interface Side {
  side_id: string;
  team_id: string | null;
  name: string;
}

export interface SheetJson {
  match: {
    id: string;
    label: string;
    round: number;
    kind: "placements" | "series" | "rounds";
    state: string;
    sides: Side[];
    winner: string | null;
    best_of: number;
  };
  order: string[];
  order_from: "crew" | "read" | "none";
  games: string[][];
  wins: Record<string, number> | null;
  places: Record<string, number> | null;
  screens: ScreenJson[];
  suggestions: { kind: string; name: string; grounds: string }[];
  preview: {
    person: { name: string };
    before: { rank: number; points: number } | null;
    after: { rank: number; points: number };
  }[];
  reader: { available: boolean };
}

export const ordinal = (n: number): string => {
  const v = n % 100;
  const tail = v >= 11 && v <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${String(n)}${tail}`;
};

/** One operation of the page as a small button form. */
export const op = (
  base: string,
  label: Slot,
  fields: Record<string, string>,
  variant: "primary" | "secondary" | "ghost" = "secondary",
  o: { disabled?: boolean; cls?: string } = {},
): Html =>
  form(
    base,
    html`${Object.entries(fields).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}" />`)}<button${attrs(
      {
        class: `lanstage-button lanstage-button--${variant} lanstage-button--sm${o.cls === undefined ? "" : ` ${o.cls}`}`,
        type: "submit",
        disabled: o.disabled,
      },
    )}>${label}</button>`,
    "trn-press",
  );
type Slot = Html | string;

const players = (s: ScreenJson) => s.read?.players.length ?? 0;

function screenTile(base: string, s: ScreenJson, n: number, reader: boolean): Html {
  const caption = s.read === null ? "Not read yet" : `${String(players(s))} players`;
  // Not in matches yet: it counts, and is read, once it is through.
  const sending = s.state === "registering";
  return html`<figure class="trn-sc__shot${s.leads ? " trn-sc__shot--leads" : ""}">
    <a href="${s.url}" target="_blank" rel="noopener"
      ><img src="${s.url}" alt="Score screen ${String(n)}" loading="lazy"
    /></a>
    <figcaption>
      <b>Score screen ${String(n)}</b
      ><small
        >${caption} ·
        ${s.source === "crew" ? s.uploaded_by.name : `from ${s.uploaded_by.name}`}</small
      >
      ${sending ? html`<span class="trn-sc__tag">Sending…</span>` : s.leads ? html`<span class="trn-sc__tag trn-sc__tag--ok">Leads</span>` : s.merged ? html`<span class="trn-sc__tag">Merged</span>` : ""}
    </figcaption>
    <div class="lanstage-cluster trn-sc__shotacts">
      ${reader && !sending ? op(base, s.read === null ? "Read it" : "Read again", { op: "read", screen: s.id }, s.read === null ? "primary" : "secondary") : ""}
      ${s.merged && !s.leads ? op(base, "Lead the merge", { op: "lead", screen: s.id }, "ghost") : ""}
    </div>
  </figure>`;
}

/** The saved screenshots, merged (the most complete leads, D27), and the upload. */
export function screensCard(base: string, sheet: SheetJson): Html {
  const saved = sheet.screens.filter(
    (s) => s.state === "saved" || (s.state === "registering" && s.source === "crew"),
  );
  return html`<section class="lanstage-card trn-sc__card" aria-labelledby="trn-sc-shots">
    <h2 class="trn-sc__h" id="trn-sc-shots">Screenshots</h2>
    <p class="trn-sc__sub">
      Merged; the most complete
      leads${sheet.reader.available ? "" : ". The AI reader is off: score by hand"}
    </p>
    <div class="trn-sc__shots lanstage-grid lanstage-grid--small">
      ${saved.map((s, i) => screenTile(base, s, i + 1, sheet.reader.available))}
    </div>
    <form
      method="post"
      action="${PREFIX}${base}/screen"
      enctype="multipart/form-data"
      class="trn-sc__upload"
      data-autosubmit
    >
      <label class="lanstage-button lanstage-button--secondary lanstage-button--sm"
        ><input
          class="trn-tile__file"
          type="file"
          name="screen"
          accept="image/jpeg,image/png,image/webp"
          required
        />Add a score screen</label
      ><button
        class="lanstage-button lanstage-button--secondary lanstage-button--sm"
        type="submit"
        data-js-hide
      >
        Send
      </button>
    </form>
  </section>`;
}

/** The viewer's score screens that never reached matches (#1586), on their next page only. */
export function notSentNotice(list: NotSent[], zone: string): Html | "" {
  if (list.length === 0) return "";
  const at = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
  });
  return html`<div class="lanstage-notice lanstage-notice--warn" role="alert">
    ${icon("alert")}
    <div class="lanstage-notice__body">
      <p class="lanstage-notice__title">Not sent, send it again</p>
      ${list.map(
        (n) =>
          html`<p>
            Your score screen for ${n.session}, sent at ${at.format(n.sent_at)}, did not get
            through.
          </p>`,
      )}
    </div>
  </div>`;
}

/** A player's screenshot from the hub: a draft until the game master adds it (D26 B). */
export function draftsCard(base: string, sheet: SheetJson, zone: string): Html | "" {
  const drafts = sheet.screens.filter((s) => s.state === "draft");
  if (drafts.length === 0) return "";
  const at = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(
      new Date(iso),
    );
  return html`<section
    class="lanstage-card trn-sc__card trn-sc__card--draft"
    aria-labelledby="trn-sc-drafts"
  >
    <h2 class="trn-sc__h" id="trn-sc-drafts">A player's screenshot: draft</h2>
    ${drafts.map(
      (s) =>
        html`<div class="trn-sc__draft">
          <a href="${s.url}" target="_blank" rel="noopener"
            ><img src="${s.url}" alt="Draft from ${s.uploaded_by.name}" loading="lazy"
          /></a>
          <div>
            <p class="trn-sc__sub">
              Sent by ${s.uploaded_by.name} from the hub at ${at(s.created_at)}
            </p>
            <p>
              ${s.read === null ? "Not read yet" : `Same match, ${String(players(s))} players`}<br /><span
                class="trn-sc__warn"
                >Counts only if you add it</span
              >
            </p>
            <div class="lanstage-cluster">
              ${op(base, "Add to the merge", { op: "decide", screen: s.id, decision: "saved" }, "primary")}
              ${op(base, "Dismiss", { op: "decide", screen: s.id, decision: "discarded" })}
            </div>
          </div>
        </div>`,
    )}
  </section>`;
}

const sideName = (sheet: SheetJson, id: string) =>
  sheet.match.sides.find((s) => s.side_id === id)?.name ?? id;

function placements(base: string, sheet: SheetJson): Html {
  return html`<ol class="trn-sc__places">
      ${[
        ...sheet.order.flatMap((id) => sheet.match.sides.filter((s) => s.side_id === id)),
        ...sheet.match.sides.filter((s) => !sheet.order.includes(s.side_id)),
      ].map((s) => {
        const at = sheet.order.indexOf(s.side_id);
        return html`<li>
          ${op(
            base,
            html`<span class="trn-sc__place">${at < 0 ? "took part" : ordinal(at + 1)}</span
              ><span>${s.name}</span>`,
            { op: "tap", side: s.side_id },
            "ghost",
            {
              cls: `trn-sc__pick${at === 0 ? " trn-sc__pick--first" : at > 0 ? " trn-sc__pick--placed" : ""}`,
            },
          )}
        </li>`;
      })}
    </ol>
    <p class="trn-sc__sub">
      Tap 1st, then 2nd, …; tap again to change. Everyone else took
      part.${sheet.order.length > 0 ? html` ${op(base, "Clear", { op: "clear" })}` : ""}
    </p>`;
}

function series(base: string, sheet: SheetJson): Html {
  const wins = sheet.wins ?? {};
  const next = sheet.games.length + 1;
  return html`<p class="trn-sc__score">
      ${sheet.match.sides.map((s) => html`<span><b>${String(wins[s.side_id] ?? 0)}</b> ${s.name}</span>`)}
    </p>
    <ol class="trn-sc__games">
      ${sheet.games.map((g, i) => html`<li>Game ${String(i + 1)}: <b>${sideName(sheet, g[0] ?? "")}</b> won</li>`)}
    </ol>
    <p class="trn-sc__sub">
      Game ${String(next)} of best of ${String(sheet.match.best_of)}: who won?
    </p>
    <div class="lanstage-cluster">
      ${sheet.match.sides.map((s) => op(base, s.name, { op: "game", side: s.side_id }, "secondary"))}
      ${sheet.games.length > 0 ? op(base, "Take back the last game", { op: "ungame" }, "ghost") : ""}
    </div>`;
}

function rounds(base: string, sheet: SheetJson): Html {
  const places = sheet.places ?? {};
  return html`<ol class="trn-sc__games">
      ${sheet.games.map((g, i) => html`<li>Round ${String(i + 1)}: ${g.map((x) => sideName(sheet, x)).join(", ")}</li>`)}
    </ol>
    <p class="trn-sc__sub">
      Round ${String(sheet.games.length + 1)}: tap the players in finishing order, then save the
      round.
    </p>
    ${placements(base, sheet)}
    <div class="lanstage-cluster">
      ${op(base, `Save round ${String(sheet.games.length + 1)}`, { op: "round" }, "primary", { disabled: sheet.order.length === 0 })}
      ${sheet.games.length > 0 ? op(base, "Take back the last round", { op: "ungame" }, "ghost") : ""}
    </div>
    ${
      Object.keys(places).length === 0
        ? ""
        : html`<p class="trn-sc__sub">Places so far (shared on a tie):</p>
            <ol class="trn-sc__games">
              ${sheet.match.sides.map((s) => html`<li>${places[s.side_id] === undefined ? "–" : ordinal(places[s.side_id] as number)} ${s.name}</li>`)}
            </ol>`
    }`;
}

/** The result by the match's mode; nothing is pre-picked (E13). */
export function resultCard(base: string, sheet: SheetJson): Html {
  const from =
    sheet.order_from === "read"
      ? "Read from the screenshots"
      : sheet.order_from === "crew"
        ? "Placed by you"
        : "Nothing placed yet";
  return html`<section class="lanstage-card trn-sc__card" aria-labelledby="trn-sc-result">
    <h2 class="trn-sc__h" id="trn-sc-result">The result</h2>
    <p class="trn-sc__sub">
      ${sheet.match.kind === "placements" ? from : sheet.match.kind === "series" ? "Map wins, game by game" : "Solo rounds, summed or averaged"}
    </p>
    ${sheet.match.kind === "placements" ? placements(base, sheet) : sheet.match.kind === "series" ? series(base, sheet) : rounds(base, sheet)}
  </section>`;
}

const TITLES: Record<string, string> = {
  mvp: "MVP",
  most_deaths: "Most deaths",
  dominating: "Dominating",
};

/** D28: the AI's suggestions with their grounds; the crew gives any of them as an award. */
export function suggestionsCard(
  base: string,
  sheet: SheetJson,
  rowOf: (name: string) => { key: string; person: { name: string } | null } | undefined,
): Html {
  return html`<section class="lanstage-card trn-sc__card" aria-labelledby="trn-sc-ai">
    <h2 class="trn-sc__h" id="trn-sc-ai">Suggested by the AI reader</h2>
    <p class="trn-sc__sub">With its grounds. You decide.</p>
    ${
      sheet.suggestions.length === 0
        ? html`<p class="lanstage-muted">
            No suggestions: the screenshots show no stats to go by.
          </p>`
        : sheet.suggestions.map((s) => {
            const r = rowOf(s.name);
            const key = r?.key ?? null;
            // A linked screenshot name is shown as the person it stands for.
            const who =
              r?.person == null || r.person.name === s.name
                ? s.name
                : `${r.person.name} (${s.name})`;
            const mvp = s.kind === "mvp";
            return html`<div class="trn-sc__sugg${mvp ? " trn-sc__sugg--mvp" : ""}">
              <div><b>${TITLES[s.kind] ?? s.kind}: ${who}</b><small>${s.grounds}</small></div>
              ${key === null ? "" : op(base, mvp ? "Give ⭐" : "Give a badge", { op: "award", key, name: TITLES[s.kind] ?? s.kind, reason: s.grounds, points: mvp ? "" : "0", award: mvp ? "mvp" : "" }, mvp ? "primary" : "secondary")}
            </div>`;
          })
    }
    <p class="trn-sc__sub">Extra points or any award: the ⭐ on a row</p>
  </section>`;
}

/** The standings as they would be with this sheet, per person: rank before → after. */
export function previewCard(sheet: SheetJson): Html {
  return html`<section class="lanstage-card trn-sc__card" aria-labelledby="trn-sc-preview">
    <h2 class="trn-sc__h" id="trn-sc-preview">The standings preview</h2>
    ${
      sheet.preview.length === 0
        ? html`<p class="lanstage-muted">Shown once people are placed.</p>`
        : html`<ol class="trn-sc__moves">
            ${sheet.preview.map((p) => {
              const move = p.before === null ? 0 : p.before.rank - p.after.rank;
              return html`<li>
                <span>${p.person.name}</span
                ><span
                  >${p.before === null ? "new" : ordinal(p.before.rank)} →
                  ${ordinal(p.after.rank)}</span
                ><span
                  class="trn-sc__move trn-sc__move--${move > 0 ? "up" : move < 0 ? "down" : "same"}"
                  >${move > 0 ? `▲${String(move)}` : move < 0 ? `▼${String(-move)}` : "–"}</span
                >
              </li>`;
            })}
          </ol>`
    }
  </section>`;
}
