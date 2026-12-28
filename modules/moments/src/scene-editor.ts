/**
 * One scene's editor (#1705, the accepted drawings scenes-1280 and scene-390): its name and zones,
 * "Comes on when one of these is true" with only the reasons it has, then the screens, and "More"
 * closed. Every field is one sceneFromForm (scene-form.ts) reads back, so a scene opens and saves
 * unchanged. Adding or removing a reason is a round trip to `/scenes/draft`, which saves nothing.
 */
import type { Html } from "@lanstage/ui";
import { attrs, html, undoAttrs } from "@lanstage/ui";
import type { LayoutChoice } from "./cues/screen.js";
import { PREFIX } from "./page-kit.js";
import type { ZoneName } from "./page-kit.js";
import { addable } from "./scene-form.js";
import type { Reason } from "./scene-form.js";
import { choiceChip, kindChips, layoutPicker, zonesPick } from "./scene-pickers.js";
import {
  FEATURE_WORDS,
  MOOD_WORDS,
  MOTION_WORDS,
  REASON_LABELS,
  kindWords,
  moreWords,
} from "./scene-words.js";
import { HERO_FEATURES, MOODS, MOTIONS } from "./scenes.js";
import type { Condition, Scene } from "./scenes.js";

export interface EditorContext {
  zones: readonly string[];
  zoneName: ZoneName;
  revision: number;
  /** The event's kinds, or null while the agenda does not answer. */
  kinds: readonly { key: string; name: string }[] | null;
  /** The layouts Studio offers, or null while Screen does not answer. */
  layouts: readonly LayoutChoice[] | null;
  /** Not saved yet: "New" opened it. */
  isNew: boolean;
}

const DRAFT = `${PREFIX}scenes/draft`;

/** "Add another reason"'s buttons, in the drawing's words. */
const ADD_WORDS: Record<Reason, string> = {
  time: "Time of day",
  agenda: "The run of show",
  checkins: "Check-ins an hour",
  presence: "People online, over, under or between",
  games: "A game surging",
  crew: "The crew button",
};

const number = (
  name: string,
  value: number | undefined,
  label: string,
  o: { min: number; max: number; unit?: string; required?: boolean },
) =>
  html`<span class="moments-unit"
    ><input
      class="lanstage-input moments-unit__input"
      type="number"
      name="${name}"
      id="${name}"
      inputmode="numeric"
      min="${o.min}"
      max="${o.max}"
      step="1"
      value="${value === undefined || Number.isNaN(value) ? "" : value}"
      aria-label="${label}"
      ${o.required === false ? "" : "required"}
    />${o.unit === undefined ? "" : html`<span class="moments-unit__text">${o.unit}</span>`}</span
  >`;

const select = (
  name: string,
  value: string,
  options: readonly [string, string][],
  o: { label?: string } = {},
) =>
  html`<select
    class="lanstage-input"
    id="${name}"
    name="${name}"
    ${o.label === undefined ? "" : html`aria-label="${o.label}"`}
  >
    ${options.map(([v, l]) => html`<option value="${v}" ${v === value ? "selected" : ""}>${l}</option>`)}
  </select>`;

function reasonBody(c: Condition, i: number, ctx: EditorContext, kindName: (k: string) => string) {
  const p = (k: string) => `c${String(i)}_${k}`;
  switch (c.type) {
    case "time":
      return html`<span class="moments-unit"
          ><input
            class="lanstage-input"
            type="time"
            name="${p("from")}"
            value="${c.from}"
            aria-label="From"
            required
        /></span>
        <span class="lanstage-muted">to</span>
        <span class="moments-unit"
          ><input
            class="lanstage-input"
            type="time"
            name="${p("to")}"
            value="${c.to}"
            aria-label="Until"
            required
        /></span>`;
    case "agenda": {
      const within = c.starts_within_minutes !== undefined;
      return html`${kindChips(p("kinds"), c.kinds, ctx.kinds, kindName)}
        <span class="moments-reason__mode">
          ${select(
            p("mode"),
            within ? "within" : "on",
            [
              ["on", "is on"],
              ["within", "starts within"],
            ],
            { label: "When" },
          )}${number(p("within"), c.starts_within_minutes ?? 60, "Minutes before it starts", { min: 1, max: 720, unit: "min" })}
        </span>`;
    }
    case "checkins":
      return html`<span class="lanstage-muted">over</span
        >${number(p("over"), c.over, "Check-ins an hour, over", { min: 0, max: 100_000 })}`;
    case "presence":
      return html`<span class="lanstage-muted">over</span
        >${number(p("over"), c.over, "People online, over", { min: 0, max: 1_000_000, required: false })}
        <span class="lanstage-muted">and under</span
        >${number(p("under"), c.under, "People online, under", { min: 0, max: 1_000_000, required: false })}`;
    case "games":
      return html``;
    case "crew":
      return number(p("minutes"), c.minutes, "The button holds for", {
        min: 1,
        max: 720,
        unit: "min",
      });
  }
}

function reasons(s: Scene, ctx: EditorContext): Html {
  const kindName = (k: string) => ctx.kinds?.find((x) => x.key === k)?.name ?? kindWords(k);
  const rows = s.when.map(
    (c, i) =>
      html`<div class="moments-reason" role="group" aria-labelledby="reason-${i}">
        <input type="hidden" name="c${i}_type" value="${c.type}" />
        <p class="moments-reason__label" id="reason-${i}">${REASON_LABELS[c.type]}</p>
        <div class="moments-reason__body">${reasonBody(c, i, ctx, kindName)}</div>
        <button
          class="lanstage-button lanstage-button--ghost lanstage-button--sm moments-reason__drop"
          type="submit"
          name="drop"
          value="${i}"
          formaction="${DRAFT}"
          formnovalidate
          aria-label="Remove: ${REASON_LABELS[c.type]}"
          title="Remove"
        >
          ×
        </button>
      </div>`,
  );
  const add = addable(s);
  return html`<fieldset class="moments-fieldset moments-reasons">
    <legend class="moments-editor__heading">Comes on when one of these is true</legend>
    <input type="hidden" name="reasons" value="${s.when.length}" />
    ${
      rows.length === 0
        ? html`<p class="lanstage-muted moments-reason__none">Always, when nothing above fits.</p>`
        : rows
    }
    <details class="moments-add">
      <summary class="lanstage-button lanstage-button--secondary">+ Add another reason</summary>
      <div class="lanstage-cluster">
        ${add.map(
          (r) =>
            html`<button
              class="lanstage-button lanstage-button--ghost lanstage-button--sm"
              type="submit"
              name="add"
              value="${r}"
              formaction="${DRAFT}"
              formnovalidate
            >
              ${ADD_WORDS[r]}
            </button>`,
        )}
      </div>
    </details>
  </fieldset>`;
}

function field(id: string, label: string, input: Html): Html {
  return html`<div class="lanstage-field">
    <label class="lanstage-field__label" for="${id}">${label}</label>${input}
  </div>`;
}

const check = (name: string, label: string, checked: boolean) =>
  html`<div class="lanstage-field lanstage-field--check">
    <input
      class="lanstage-check"
      type="checkbox"
      id="${name}"
      name="${name}"
      value="yes"
      ${checked ? "checked" : ""}
    />
    <label class="lanstage-field__label" for="${name}">${label}</label>
  </div>`;

function more(s: Scene): Html {
  const t = s.then;
  const colour = (k: "primary" | "accent", label: string, fallback: string) =>
    html`<div class="moments-colour">
      ${check(`palette_${k}_on`, label, t.palette?.[k] !== undefined)}
      <input
        class="lanstage-input moments-colour__input"
        type="color"
        name="palette_${k}"
        aria-label="${label}"
        value="${t.palette?.[k] ?? fallback}"
      />
    </div>`;
  return html`<details class="moments-more">
    <summary class="moments-more__face">
      <span class="moments-editor__heading">More</span>
      <span class="lanstage-small lanstage-muted">${moreWords(s)}</span>
    </summary>
    <div class="moments-more__body">
      <fieldset class="moments-fieldset">
        <legend class="lanstage-field__label">Own colours (the theme stays)</legend>
        <div class="moments-pair">
          ${colour("primary", "Own main colour", "#3b82f6")}${colour("accent", "Own accent colour", "#f59e0b")}
        </div>
      </fieldset>
      <div class="moments-pair">
        ${field(
          "sound",
          "Sound",
          select("sound", t.sound === null ? "" : t.sound ? "on" : "off", [
            ["", "Keep the zone's"],
            ["on", "On"],
            ["off", "Off"],
          ]),
        )}
        <div class="lanstage-field moments-pair__check">
          ${check("quiet", "Quiet mode: calm at most, urgent sounds only", t.quiet)}
        </div>
      </div>
      <fieldset class="moments-fieldset">
        <legend class="lanstage-field__label">What the main spot leaves out</legend>
        <div class="lanstage-chips">
          ${HERO_FEATURES.map((f) => choiceChip("hero_off", f, FEATURE_WORDS[f] ?? f, t.hero_off.includes(f)))}
        </div>
      </fieldset>
      <div class="moments-pair">
        <div class="lanstage-field">
          <label class="lanstage-field__label" for="hold_minutes">Stays at least</label>
          ${number("hold_minutes", s.hold_minutes, "Stays at least, minutes", { min: 0, max: 240, unit: "min" })}
        </div>
        <div class="lanstage-field">
          <label class="lanstage-field__label" for="blend_seconds">Blends in over</label>
          ${number("blend_seconds", s.blend_seconds, "Blends in over, seconds", { min: 0, max: 600, unit: "s" })}
        </div>
      </div>
      <p class="lanstage-small lanstage-muted">
        Staying keeps scenes from flipping back and forth; colours and mood blend in slowly.
      </p>
    </div>
  </details>`;
}

export function editorView(s: Scene, ctx: EditorContext): Html {
  const t = s.then;
  const layoutZones = [
    ...ctx.zones,
    ...Object.keys(t.layouts).filter((z) => !ctx.zones.includes(z)),
  ];
  // Its row and the editor go at once, back on Undo (#1671); the list then takes the width.
  const remove = ctx.isNew
    ? ""
    : html`<form${attrs({ method: "post", action: `${PREFIX}scenes/delete`, ...undoAttrs(`"${s.name}" deleted`, `#scene-${s.key}, .moments-scenes-edit`) })}>
        <input type="hidden" name="key" value="${s.key}" /><input
          type="hidden"
          name="revision"
          value="${ctx.revision}"
        />
        <button
          class="lanstage-button lanstage-button--ghost lanstage-danger-link"
          type="submit"
          aria-label="Delete ${s.name}"
        >
          Delete
        </button>
      </form>`;
  return html`<section class="lanstage-card moments-editor" aria-labelledby="scene-title">
    <div class="moments-editor__head">
      <h2 class="lanstage-card__title" id="scene-title">${s.name}</h2>
      ${remove}
    </div>
    <form class="lanstage-form moments-form" method="post" action="${PREFIX}scenes/save">
      <button class="lanstage-sr-only" type="submit" tabindex="-1" aria-hidden="true">
        Save scene
      </button>
      <input type="hidden" name="key" value="${s.key}" />
      <input type="hidden" name="revision" value="${ctx.revision}" />
      ${ctx.isNew ? html`<input type="hidden" name="new" value="yes" />` : ""}
      <div class="moments-pair">
        ${field("name", "Name", html`<input class="lanstage-input" id="name" name="name" maxlength="60" required value="${s.name}" />`)}
        ${zonesPick(s.zones, ctx.zones, ctx.zoneName)}
      </div>
      ${reasons(s, ctx)}
      <hr class="moments-editor__rule" />
      <h3 class="moments-editor__heading">Then the screens</h3>
      <div class="moments-pair">
        ${field("motion", "Movement", select("motion", t.motion ?? "", [["", "Keep the event's"], ...MOTIONS.map((m): [string, string] => [m, MOTION_WORDS[m] ?? m])]))}
        ${field("stage_mood", "Background mood", select("stage_mood", t.stage_mood ?? "", [["", "Follow the day"], ...MOODS.map((m): [string, string] => [m, MOOD_WORDS[m] ?? m])]))}
      </div>
      <div class="moments-pair">
        ${layoutZones.map((z) =>
          layoutPicker(
            z,
            ctx.zones.includes(z)
              ? `Layout in ${ctx.zoneName(z)}`
              : `Layout in ${ctx.zoneName(z)} (no longer a zone)`,
            t.layouts[z],
            ctx.layouts,
          ),
        )}
      </div>
      <hr class="moments-editor__rule" />
      ${more(s)}
      <div class="lanstage-cluster">
        <button class="lanstage-button lanstage-button--primary" type="submit">Save scene</button>
        <a class="lanstage-button lanstage-button--ghost" href="${PREFIX}scenes">Cancel</a>
      </div>
    </form>
  </section>`;
}
