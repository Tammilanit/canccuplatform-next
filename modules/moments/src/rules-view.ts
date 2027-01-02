/**
 * Priorities → Built-in rules (mockup 08, the PO's notes on O5): one row per rule on one shared
 * grid, its regions and zones as chips, its seconds on a slider and its cue picked from the
 * event's cues, so nothing is typed. Server-drawn; the slider's value line is kept live by
 * static/moments.js and reads right without it.
 */
import type { Html } from "@lanstage/ui";
import { html } from "@lanstage/ui";
import { CLASSES, UNFILLED } from "./arbiter.js";
import { cueTitle } from "./cues/names.js";
import { PREFIX } from "./page-kit.js";
import type { ZoneName } from "./page-kit.js";
import type { RuleView } from "./rules.js";
import { capital, eventWords } from "./story/words.js";
import { PIZZA_LATE } from "./times.js";
import { CLASS_NAMES } from "./views.js";

/** The region roles in chain order, biggest first: ticked chips save in this order. */
const REGIONS: [string, string][] = [
  ["full", "Full screen"],
  ["hero", "Main spot"],
  ["rail", "Rail"],
  ["venue_rail", "Venue rail"],
  ["ticker", "Ticker"],
  ["overlay", "Overlay"],
];

/** The slider's range: a rule's moment shows up to 10 minutes after its last ask, in 5 s steps. */
export const SECONDS = { min: 5, max: 600, step: 5 };

export function secondsText(n: number): string {
  if (n < 60) return `${String(n)} s`;
  const m = Math.floor(n / 60);
  const s = n % 60;
  return s === 0 ? `${String(m)} min` : `${String(m)} min ${String(s)} s`;
}

/**
 * When each built-in rule fires, in the organiser's words (#1697): the events it listens to are
 * the platform's, never shown. A rule not listed reads its events in words.
 */
const WHEN: Record<string, string> = {
  match_called: "When a match is called",
  standings: "When the standings change",
  finals_result: "When a final ends",
  pizza:
    "When a food order opens, is about to close, is placed or changes, and when the food arrives",
  hot_game: "When a game surges",
  // The mini tourney's news (#1723); their time is the Finals tab's, on the Discord page.
  finals_open: "When a Finals season opens for sign-up",
  finals_drawn: "When the Finals teams are drawn",
  finals_decided: "When a Finals result comes in",
  finals_champion: "When the Finals champions are known",
};
const whenText = (r: RuleView): string =>
  WHEN[r.rule_id] ?? `When ${r.on.map(eventWords).join(" or ")}`;

function chips(
  name: string,
  values: [string, string][],
  on: readonly string[],
  disabled: string,
): Html {
  return html`<span class="lanstage-chips"
    >${values.map(
      ([v, label]) =>
        html`<label class="lanstage-chip"
          ><input
            type="checkbox"
            name="${name}"
            value="${v}"
            ${on.includes(v) ? " checked" : ""}${disabled}
          />${label}</label
        >`,
    )}</span
  >`;
}

/** The pizza rule's own time (#1485): On the way stays this long past the order's estimate. */
const late = (id: string, minutes: number, dis: string): Html =>
  html`<label for="late-${id}">On the way stays after its estimate</label
    ><span class="lanstage-inputgroup"
      ><input
        class="lanstage-input"
        id="late-${id}"
        type="number"
        inputmode="numeric"
        name="late_minutes"
        min="${String(PIZZA_LATE.min)}"
        max="${String(PIZZA_LATE.max)}"
        step="1"
        required
        value="${String(minutes)}"
        ${dis}
      /><span class="lanstage-inputgroup__add">min</span></span
    >`;

type RulesOptions = { zones: string[]; zoneName: ZoneName; cues: string[]; canWrite: boolean };

function ruleRow(r: RuleView, o: RulesOptions): Html {
  const dis = o.canWrite ? "" : " disabled";
  const id = r.rule_id;
  // A rule that already names an unfilled class keeps it, so a save does not change it.
  const offered = CLASSES.filter(
    (c) => c !== "emergency" && (!UNFILLED.includes(c) || c === r.class),
  );
  const classes = offered.map(
    (c) =>
      html`<option value="${c}" ${c === r.class ? " selected" : ""}>${CLASS_NAMES[c]}</option>`,
  );
  // A zone the rule names that no screen reported yet stays ticked, so a save keeps it.
  const zones = [...new Set([...o.zones, ...r.zones])].map((z): [string, string] => [
    z,
    o.zoneName(z),
  ]);
  const cues = [...new Set([...o.cues, ...(r.cue === null ? [] : [r.cue])])];
  const max = Math.max(SECONDS.max, Math.ceil(r.ttl_seconds / SECONDS.step) * SECONDS.step);
  return html`<form class="moments-rule" method="post" action="${PREFIX}rules/${id}">
    <input type="hidden" name="revision" value="${r.revision}" /><input
      type="hidden"
      name="template"
      value="${r.template}"
    />
    <div class="moments-rule__name">
      <div class="lanstage-field lanstage-field--check">
        <input
          class="lanstage-check"
          type="checkbox"
          id="on-${id}"
          name="enabled"
          value="true"
          ${r.enabled ? " checked" : ""}${dis}
        />
        <label class="lanstage-field__label" for="on-${id}"
          >${capital(id.replaceAll("_", " "))}</label
        >
      </div>
      <p class="lanstage-small lanstage-muted">${whenText(r)}</p>
    </div>
    <label class="moments-rule__class lanstage-small"
      >As
      <select class="lanstage-input" name="class" ${dis}>
        ${classes}
      </select></label
    >
    <div class="moments-rule__seconds lanstage-small">
      <label for="ttl-${id}">Shows for</label>
      <input
        class="moments-range"
        id="ttl-${id}"
        type="range"
        name="ttl_seconds"
        min="${String(SECONDS.min)}"
        max="${String(max)}"
        step="${String(SECONDS.step)}"
        value="${String(r.ttl_seconds)}"
        data-seconds${dis}
      />
      <output for="ttl-${id}" data-seconds-out>${secondsText(r.ttl_seconds)}</output>
      ${r.late_minutes === undefined ? "" : late(id, r.late_minutes, dis)}
    </div>
    <label class="moments-rule__cue lanstage-small"
      >Cue
      <select class="lanstage-input" name="cue" ${dis}>
        <option value="">No cue</option>
        ${cues.map((c) => html`<option value="${c}" ${c === r.cue ? " selected" : ""}>${cueTitle(c)}</option>`)}
      </select></label
    >
    <fieldset class="moments-fieldset moments-rule__regions">
      <legend class="lanstage-small">Regions</legend>
      ${chips("regions", REGIONS, r.regions, dis)}
    </fieldset>
    <fieldset class="moments-fieldset moments-rule__zones">
      <legend class="lanstage-small">
        Zones <span class="lanstage-muted">(none: every zone)</span>
      </legend>
      ${chips("zones", zones, r.zones, dis)}
    </fieldset>
    ${o.canWrite ? html`<button class="lanstage-button lanstage-button--secondary lanstage-button--sm moments-rule__save" type="submit">Save</button>` : ""}
  </form>`;
}

export function rulesView(rules: RuleView[], o: RulesOptions): Html {
  return html`<section class="lanstage-card moments-rules">
    <h2 class="lanstage-card__title">Built-in rules</h2>
    <p class="lanstage-small lanstage-muted">
      What fires by itself when Tournament, Food and Games report. Each rule's cue is set up on the
      Cues tab: its picture and its sound.
    </p>
    ${rules.map((r) => ruleRow(r, o))}
  </section>`;
}
