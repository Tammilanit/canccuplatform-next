/**
 * Priorities → Times on the screens (#1485): the event's times in groups under plain names, one
 * box with its unit per time, as the tournament's timings (frame r5-08b), and the shared timing
 * strip (packages/ui `lanstage-strip`) where the times follow each other. Server-drawn.
 */
import type { Html } from "@lanstage/ui";
import { html } from "@lanstage/ui";
import { PREFIX } from "./page-kit.js";
import { TIMES } from "./times.js";
import type { TimeKey, Times } from "./times.js";

const LABELS: Record<TimeKey, string> = {
  updated_seconds: "Updated shows",
  all_clear_seconds: "All clear shows",
  hype_build_minutes: "Builds over",
  hype_fall_minutes: "Falls over",
};

function box(key: TimeKey, value: number, canWrite: boolean): Html {
  const r = TIMES[key];
  return html`<div class="lanstage-field">
    <label class="lanstage-field__label" for="times-${key}">${LABELS[key]}</label>
    <span class="lanstage-inputgroup"
      ><input
        class="lanstage-input"
        id="times-${key}"
        type="number"
        inputmode="numeric"
        name="${key}"
        min="${String(r.min)}"
        max="${String(r.max)}"
        step="1"
        required
        value="${String(value)}"
        ${canWrite ? "" : " disabled"}
      /><span class="lanstage-inputgroup__add">${r.unit}</span></span
    >
  </div>`;
}

const part = (text: string, full = false): Html =>
  html`<span class="lanstage-strip__part${full ? " lanstage-strip__part--full" : ""}"
    >${text}</span
  >`;

/** The hype's times in the order the hall sees them: building, the big item, falling. */
const hypeStrip = (t: Times): Html =>
  html`<div class="lanstage-strip" aria-hidden="true">
    ${part(`builds ${String(t.hype_build_minutes)} min`)}${part("the big item", true)}${t.hype_fall_minutes > 0 ? part(`falls ${String(t.hype_fall_minutes)} min`) : ""}
  </div>`; // prettier-ignore

/** A group: its plain name, its boxes on one row, what the times do. */
const group = (title: string, boxes: Html, after: Html | string, hint: string): Html =>
  html`<div class="lanstage-stack">
    <h3 class="lanstage-overline">${title}</h3>
    <div class="lanstage-cluster">${boxes}</div>
    ${after}
    <p class="lanstage-field__hint">${hint}</p>
  </div>`;

export function timesView(t: Times, canWrite: boolean, revision: number): Html {
  const fields = html`${group(
    "Announcements",
    html`${box("updated_seconds", t.updated_seconds, canWrite)}${box("all_clear_seconds", t.all_clear_seconds, canWrite)}`,
    "",
    "Updated: the chip on a live announcement after an edit. All clear: on the rail when an emergency ends. Each 10 to 600 s.",
  )}${group(
    "The hype around a big item",
    html`${box("hype_build_minutes", t.hype_build_minutes, canWrite)}${box("hype_fall_minutes", t.hype_fall_minutes, canWrite)}`,
    hypeStrip(t),
    "A big item is a public tournament or ceremony on the agenda: the screens grow livelier before it and calm down after. Builds 5 to 240 min · falls 0 to 120 min (0: calm at once).",
  )}`; // prettier-ignore
  return html`<section class="lanstage-card moments-times" aria-labelledby="times-title">
    <h2 class="lanstage-card__title" id="times-title">Times on the screens</h2>
    <p class="lanstage-small lanstage-muted">
      For the whole event. Each rule's time is on its row below; the cues' and the stories' are on
      their own tabs.
    </p>
    ${
      canWrite
        ? html`<form method="post" action="${PREFIX}priorities" id="moments-times" class="lanstage-form">
            <input type="hidden" name="do" value="times" /><input type="hidden" name="revision" value="${revision}" />
            ${fields}
            <div class="lanstage-cluster">
              <button class="lanstage-button lanstage-button--primary" type="submit">Save times</button>
            </div>
          </form>`
        : html`<div class="lanstage-form">${fields}</div>`
    }
  </section>`; // prettier-ignore
}
