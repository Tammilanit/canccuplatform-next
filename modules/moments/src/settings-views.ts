/** Priorities with the built-in rules (mockup 08) and History (mockup 09): server-drawn, `packages/ui` classes. */
import type { Html } from "@lanstage/ui";
import { attrs, emptyState, html, notice, undoAttrs } from "@lanstage/ui";

import type { AirSettings } from "./air-settings.js";
import type { Times } from "./times.js";
import { timesView } from "./times-view.js";
import { UNFILLED } from "./arbiter.js";
import type { Class } from "./arbiter.js";
import { ACTIONS } from "./history.js";
import { actionWords, originWords, outcomeWords, whyWords } from "./history-words.js";
import type { HistoryFilter, HistoryRow } from "./history.js";
import { PREFIX } from "./page-kit.js";
import type { ZoneName } from "./page-kit.js";
import type { RuleView } from "./rules.js";
import { rulesView } from "./rules-view.js";
import { CLASS_NAMES, roleName } from "./views.js";

export function prioritiesView(o: {
  scope: string;
  order: readonly Class[];
  draft: boolean;
  zones: string[];
  zoneName: ZoneName;
  own: string[];
  revision: number;
  /** The arbiter's airtime (D13): event-wide, whichever order the page shows. */
  air: AirSettings;
  /** The event's times on the screens (#1485), event-wide too. */
  times: Times;
  /** `auto`: the script draws it at once (a moved order's Preview reloads with the draft). */
  preview: { zone: string; ranks: Record<string, number>; auto: boolean } | null;
  rules: RuleView[];
  cues: string[];
  canWrite: boolean;
  done?: string | undefined;
  error?: string | undefined;
}): Html {
  const flash = o.error
    ? notice({ kind: "down", title: "Not saved", text: o.error })
    : o.done
      ? notice({ kind: "ok", title: o.done })
      : o.draft
        ? notice({
            kind: "warn",
            title: "Not saved yet",
            text: "Save the order to rank what is live by it.",
          })
        : "";
  const href = (order: readonly Class[]) =>
    `${PREFIX}priorities?scope=${encodeURIComponent(o.scope)}&order=${order.join(",")}`;
  // The rows shown; an unfilled class keeps its place in the stored order, so a move goes past
  // the shown neighbour only.
  const shown = o.order.filter((c) => !UNFILLED.includes(c));
  const moved = (i: number, by: number): Class[] => {
    const c = shown[i] as Class;
    const next = o.order.filter((x) => x !== c);
    const at = next.indexOf(shown[i + by] as Class) + (by > 0 ? 1 : 0);
    next.splice(at, 0, c);
    return next;
  };
  const name = (c: Class) => CLASS_NAMES[c];
  const staleMinutes = (c: Class) => o.air.stale_after_ms[c] / 60_000;
  // Each class's stale time ("Drop after") sits on its row (D13) and goes with the Airtime form.
  const stale = (c: Class) =>
    o.canWrite
      ? html`<label class="moments-order__stale lanstage-small lanstage-muted"
          >Drop after
          <input
            class="lanstage-input moments-order__minutes"
            type="number"
            min="1"
            max="240"
            step="1"
            required
            name="stale_${c}"
            value="${staleMinutes(c)}"
            form="moments-airtime"
            aria-label="${name(c)}: drop after, minutes"
          />
          min</label
        >`
      : html`<span class="moments-order__stale lanstage-small lanstage-muted"
          >Drop after ${staleMinutes(c)} min</span
        >`;
  // Only the order counts, so no rank numbers (the PO's note on O5). Emergency has no handle.
  const rows = shown.map((c, i) => {
    const locked = c === "emergency";
    const movable = !locked && o.canWrite;
    const arrow = (by: number, label: string, glyph: string) =>
      html`<a
        class="lanstage-button lanstage-button--ghost lanstage-button--sm"
        href="${href(moved(i, by))}"
        aria-label="Move ${name(c)} ${label}"
        >${glyph}</a
      >`;
    // Without the script the arrows still move a class, as a draft in the address.
    const arrows = movable
      ? html`<noscript
          ><span class="lanstage-cluster"
            >${i > 1 ? arrow(-1, "up", "▲") : ""}${i < shown.length - 1 ? arrow(1, "down", "▼") : ""}</span
          ></noscript
        >`
      : "";
    return html`<li
      class="moments-order__row${locked ? " moments-order__row--locked" : ""}"
      data-class="${c}"
    >
      ${movable ? html`<button class="moments-order__handle" type="button" data-order-handle aria-label="Move ${name(c)}" aria-describedby="order-help">⋮⋮</button>` : html`<span class="moments-order__handle" aria-hidden="true"></span>`}<span
        class="moments-order__name"
        >${name(c)}${locked ? html` <span class="lanstage-small lanstage-muted">locked at the top</span>` : ""}</span
      >${locked ? "" : stale(c)}${arrows}
    </li>`;
  });
  const scopes = [
    ["", "Event order"],
    ...o.zones.map((z) => [
      z,
      `${o.zoneName(z)} · ${o.own.includes(z) ? "own order" : "event order"}`,
    ]),
  ];
  const save = o.canWrite
    ? html`<form method="post" action="${PREFIX}priorities" class="lanstage-cluster">
          <input type="hidden" name="scope" value="${o.scope}" /><input
            type="hidden"
            name="order"
            data-order-input
            value="${o.order.join(",")}"
          /><input type="hidden" name="revision" value="${o.revision}" />
          <button
            class="lanstage-button lanstage-button--primary"
            type="submit"
            name="do"
            value="save"
          >
            Save order
          </button>
          ${o.scope === "" ? html`<button${attrs({ class: "lanstage-button lanstage-button--ghost", type: "submit", name: "do", value: "reset", ...undoAttrs("Order reset to default") })}>Reset to default</button>` : o.own.includes(o.scope) ? html`<button${attrs({ class: "lanstage-button lanstage-button--ghost", type: "submit", name: "do", value: "follow", ...undoAttrs(`${o.zoneName(o.scope)} follows the event order`) })}>Follow the event order</button>` : ""}
        </form>
        <p class="lanstage-small" data-order-unsaved hidden>
          Not saved yet: save the order to rank what is live by it.
        </p>
        <p class="lanstage-small lanstage-muted">
          Takes effect at once, also on what is live; nothing ends. Recorded with your name.
        </p>`
    : "";
  const preview =
    o.preview === null
      ? ""
      : html`<section class="lanstage-card moments-preview">
          <h2 class="lanstage-card__title">
            Preview: what ${o.zoneName(o.preview.zone)} would show
          </h2>
          <p class="lanstage-small lanstage-muted">
            With what is live now, ranked by the order on this page.
          </p>
          <div class="moments-preview__frame">
            <iframe
              src="/screen/zones/${encodeURIComponent(o.preview.zone)}"
              title="Preview of ${o.zoneName(o.preview.zone)}"
              data-preview
              data-zone="${o.preview.zone}"
              data-ranks="${JSON.stringify(o.preview.ranks)}"
              ${o.preview.auto ? " data-preview-auto" : ""}
            ></iframe>
          </div>
          <button class="lanstage-button lanstage-button--secondary" type="button" data-preview-run>
            Preview
          </button>
          <p class="lanstage-small" data-preview-note hidden></p>
        </section>`;
  return html`${flash}
    <div class="moments-priorities">
      <section class="lanstage-card">
        <h2 class="lanstage-card__title">Order: higher wins</h2>
        <nav class="moments-scopes" aria-label="Where the order applies">
          ${scopes.map(([v, label]) => html`<a class="lanstage-badge${v === o.scope ? " lanstage-badge--primary" : " lanstage-badge--plain"}" href="${PREFIX}priorities?scope=${encodeURIComponent(v ?? "")}">${label}</a>`)}
        </nav>
        ${o.canWrite ? html`<p class="lanstage-small lanstage-muted" id="order-help">Drag a row by its handle to change the order. With a keyboard, use the arrow keys. Emergency stays at the top.</p>` : ""}
        <p class="lanstage-small lanstage-muted">
          Drop after: a moment still waiting that long is dropped, so old news never comes back.
        </p>
        <ol class="moments-order" data-order>
          ${rows}
        </ol>
        <p class="moments-said" aria-live="polite" data-order-said></p>
        ${save}
      </section>
      ${airtime(o.air, o.canWrite, o.revision)} ${preview}
    </div>
    ${timesView(o.times, o.canWrite, o.revision)}
    ${rulesView(o.rules, {
      zones: o.zones,
      zoneName: o.zoneName,
      cues: o.cues,
      canWrite: o.canWrite,
    })}`;
}

/** The floor and the gap (D13); each class's stale time is on its row of the order. */
function airtime(air: AirSettings, canWrite: boolean, revision: number): Html {
  const field = (key: string, label: string, help: string, value: number, lo: number, hi: number) =>
    html`<div class="lanstage-field">
      <label class="lanstage-field__label" for="air-${key}">${label}</label>
      <input
        class="lanstage-input"
        id="air-${key}"
        type="number"
        name="${key}"
        min="${lo}"
        max="${hi}"
        step="1"
        required
        value="${value}"
        aria-describedby="air-${key}-help"
        ${canWrite ? "" : " disabled"}
      />
      <p class="lanstage-field__hint" id="air-${key}-help">${help}</p>
    </div>`;
  const fields = html`<div class="lanstage-form__row">
    ${field(
      "min_on_air_seconds",
      "Minimum time on air (s)",
      "A shown moment keeps the main spot this long; only the emergency and a person's new action cut in. 60–120.",
      air.min_on_air_ms / 1000,
      60,
      120,
    )}${field(
      "gap_seconds",
      "Gap between moments (s)",
      "The main spot shows the zone's own content this long between two moments. 0–30.",
      air.gap_ms / 1000,
      0,
      30,
    )}
  </div>`;
  return html`<section class="lanstage-card" aria-labelledby="air-title">
    <h2 class="lanstage-card__title" id="air-title">Airtime</h2>
    <p class="lanstage-small lanstage-muted">
      For the whole event. A moment still waiting is dropped after its class's “Drop after” minutes
      in the order.
    </p>
    ${
      canWrite
        ? html`<form
            method="post"
            action="${PREFIX}priorities"
            id="moments-airtime"
            class="lanstage-form"
          >
            <input type="hidden" name="do" value="airtime" /><input
              type="hidden"
              name="revision"
              value="${revision}"
            />
            ${fields}
            <div class="lanstage-cluster">
              <button class="lanstage-button lanstage-button--primary" type="submit">
                Save airtime
              </button>
            </div>
          </form>`
        : fields
    }
  </section>`;
}

const ORIGINS = ["rule", "crew", "emergency", "module"];
const REGIONS = ["full", "hero", "rail", "venue_rail", "ticker", "overlay"];

export function historyView(o: {
  rows: HistoryRow[];
  zones: string[];
  zoneName: ZoneName;
  filter: HistoryFilter;
  timeZone: string;
  more: number | null;
  /** A scene's name for a story's scene trigger; its key when absent. */
  sceneName?: (key: string) => string;
}): Html {
  const query = new URLSearchParams(
    Object.entries(o.filter).filter(([, v]) => v !== undefined) as [string, string][],
  ).toString();
  const select = (
    name: keyof HistoryFilter,
    label: string,
    values: string[],
    words: (v: string) => string = (v) => v,
  ) =>
    html`<div class="lanstage-field">
      <label class="lanstage-field__label" for="f-${name}">${label}</label
      ><select class="lanstage-input" id="f-${name}" name="${name}">
        <option value="">All</option>
        ${values.map((v) => html`<option value="${v}" ${o.filter[name] === v ? " selected" : ""}>${words(v)}</option>`)}
      </select>
    </div>`;
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-GB", {
      timeZone: o.timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  const table =
    o.rows.length === 0
      ? emptyState({
          icon: "clock",
          title: "Nothing yet",
          text: "Every moment's start, place, wait and end is written here.",
        })
      : html`<div class="moments-table">
          <table class="lanstage-table moments-history">
            <thead>
              <tr>
                <th>Time</th>
                <th>Zone</th>
                <th>Moment</th>
                <th>Region</th>
                <th>Why</th>
                <th>Displaced</th>
                <th>Ended or outcome</th>
              </tr>
            </thead>
            <tbody>
              ${o.rows.map(
                (r) =>
                  html`<tr>
                    <td class="lanstage-num" data-label="Time">${time(r.at)}</td>
                    <td data-label="Zone">
                      ${r.zone_key === null ? "Every zone" : o.zoneName(r.zone_key)}
                    </td>
                    <td data-label="Moment">
                      <b>${r.title}</b><br /><span class="lanstage-small lanstage-muted"
                        >${actionWords(r.action)}</span
                      >
                    </td>
                    <td data-label="Region">${r.region === null ? "—" : roleName(r.region)}</td>
                    <td data-label="Why">${whyWords(r.why, o.sceneName)}</td>
                    <td data-label="Displaced">${r.displaced ?? "—"}</td>
                    <td data-label="Ended or outcome">
                      ${r.outcome === null ? "—" : outcomeWords(r.outcome)}
                    </td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>`;
  return html`<form
      class="lanstage-grid lanstage-grid--small moments-filters"
      method="get"
      action="${PREFIX}history"
    >
      ${select("zone", "Zone", o.zones, o.zoneName)}${select("region", "Region", REGIONS, roleName)}${select("origin", "Source", ORIGINS, originWords)}${select("action", "Outcome", ACTIONS, actionWords)}
      <div class="lanstage-cluster">
        <button class="lanstage-button lanstage-button--secondary" type="submit">Filter</button
        ><a
          class="lanstage-button lanstage-button--ghost"
          href="/api/moments/history.csv${query === "" ? "" : `?${query}`}"
          >Export CSV</a
        >
      </div>
    </form>
    ${table}
    ${o.more === null ? "" : html`<p><a class="lanstage-button lanstage-button--ghost" href="${PREFIX}history?${query}${query === "" ? "" : "&"}before=${o.more}">Older</a></p>`}`;
}
