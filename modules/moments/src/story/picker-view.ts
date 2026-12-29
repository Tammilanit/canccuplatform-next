/**
 * Studio → Moments → Storyboards (docs/design/grids/05-storyboards.svg, amendment 3): the Fire band
 * above the catalogue, then one card grid per group: the event's own, "every event" (on by
 * default) and "some venues" (off). A card says what triggers the story, its rounds and sound, its
 * status and the rule it replaces; On or Off and Turn on or off, with Duplicate and Reset to
 * default in its ⋯ menu so the card fits 18rem. A preset the event has not copied yet shows the
 * platform's and is copied when turned on. Built-ins by catalogue number, the event's own A to Z.
 */
import type { Html } from "@lanstage/ui";
import { attrs, html, statusChip, undoAttrs } from "@lanstage/ui";
import { PREFIX, formKey } from "../page-kit.js";
import type { Story } from "./model.js";
import { roundsShort, soundShort, statusOf } from "./picker.js";
import { triggerChip } from "./words.js";
import type { TriggerNames } from "./words.js";
import type { PickerCtx } from "./picker.js";
import { PRESETS, PRESET_INFO } from "./presets.js";
import type { PresetGroup } from "./presets.js";
import type { Timing } from "./timing.js";
import { crewStories, flash } from "./views.js";
import type { ItemChoice, RunView } from "./views.js";

interface Row {
  story: Story;
  copied: boolean;
}

// A reset waits 10 s with Undo in the shell's undo bar (#1603): only then is the copy replaced.
const resetUndo = (action: string, label: string) =>
  action.endsWith("reset")
    ? attrs(
        undoAttrs(
          label === "Reset to default" ? "Reset to default" : "Every storyboard reset to default",
        ),
      )
    : "";

const post = (action: string, revision: number, label: string, kind = "ghost") =>
  html`<form method="post" action="${PREFIX}storyboards/${action}" ${resetUndo(action, label)}>
    ${formKey()}<input type="hidden" name="revision" value="${String(revision)}" /><button
      class="lanstage-button lanstage-button--${kind} lanstage-button--sm"
      type="submit"
    >
      ${label}
    </button>
  </form>`;

/** One action of a card's ⋯ menu. */
const item = (action: string, revision: number, label: string) =>
  html`<form method="post" action="${PREFIX}storyboards/${action}" ${resetUndo(action, label)}>
    ${formKey()}<input type="hidden" name="revision" value="${String(revision)}" /><button
      class="moments-menu__item"
      type="submit"
    >
      ${label}
    </button>
  </form>`;

function card(
  r: Row,
  ctx: PickerCtx,
  canWrite: boolean,
  revision: number,
  names?: TriggerNames,
): Html {
  const s = r.story;
  const number = s.preset === null ? null : PRESET_INFO[s.preset]?.number;
  const status = statusOf(s, ctx);
  const menu = [
    canWrite ? item(`${s.key}/duplicate`, revision, "Duplicate") : "",
    canWrite && r.copied && s.preset !== null
      ? item(`${s.key}/reset`, revision, "Reset to default")
      : "",
  ].filter((x) => x !== "");
  return html`<li class="lanstage-card moments-preset">
    <div class="moments-preset__head">
      ${r.copied ? html`<a href="${PREFIX}storyboards?edit=${s.key}"><strong>${s.name}</strong></a>` : html`<strong>${s.name}</strong>`}
      ${
        s.enabled
          ? statusChip("ok", "On", "It plays at this event when its trigger fires.")
          : statusChip("plain", "Off", "It does not play at this event.")
      }
    </div>
    <span class="lanstage-table__sub"
      >${number === undefined || number === null ? "" : `${String(number)} · `}${s.triggers.map((t) => triggerChip(t, names)).join("; ")}</span
    >
    <span class="lanstage-small">${roundsShort(s)} · ♪ ${soundShort(s)}</span>
    ${status.map((x) => html`<span class="lanstage-table__sub">${x}</span>`)}
    ${r.copied ? "" : html`<span class="lanstage-table__sub">not in this event yet: turning it on copies it</span>`}
    ${
      canWrite
        ? html`<div class="lanstage-card__foot moments-preset__foot">
            ${post(`${s.key}/toggle`, revision, s.enabled ? "Turn off" : "Turn on")}
            ${
              menu.length === 0
                ? ""
                : html`<details class="moments-menu">
                    <summary class="moments-menu__more" aria-label="More for ${s.name}">⋯</summary>
                    <div class="moments-menu__list">${menu}</div>
                  </details>`
            }
          </div>`
        : ""
    }
  </li>`;
}

/** One group: its heading, then its cards, or one dashed line with what to do. */
function group(
  title: string,
  text: string,
  rows: Row[],
  empty: string,
  o: { ctx: PickerCtx; canWrite: boolean; revision: number; names?: TriggerNames | undefined },
): Html {
  return html`<section class="moments-group">
    <h2 class="moments-group__title">${title}</h2>
    <p class="lanstage-small lanstage-muted">${text}</p>
    ${
      rows.length === 0
        ? html`<p class="moments-group__none lanstage-small">${empty}</p>`
        : html`<ul class="lanstage-grid moments-presets">
            ${rows.map((r) => card(r, o.ctx, o.canWrite, o.revision, o.names))}
          </ul>`
    }
  </section>`;
}

const GROUPS: { group: PresetGroup; title: string; text: string }[] = [
  {
    group: "every",
    title: "Every event",
    text: "On by default; idle where the trigger never comes.",
  },
  {
    group: "venues",
    title: "Some venues",
    text: "Off by default: turn on what fits the venue.",
  },
];

export function pickerView(o: {
  stories: Story[];
  runs: RunView[];
  items: ItemChoice[];
  now: number;
  ctx: PickerCtx;
  settings: Timing;
  canWrite: boolean;
  canTake: boolean;
  revision: number;
  /** The triggers' scenes and items by name; their keys when absent. */
  names?: TriggerNames;
  done?: string | undefined;
  error?: string | undefined;
}): Html {
  const byKey = new Map(o.stories.map((s) => [s.key, s]));
  const presetRows = (g: PresetGroup): Row[] =>
    PRESETS.filter((p) => PRESET_INFO[p.key]?.group === g)
      .sort((a, b) => (PRESET_INFO[a.key]?.number ?? 0) - (PRESET_INFO[b.key]?.number ?? 0))
      .map((p) => {
        const own = byKey.get(p.key);
        // Not copied means not running, whatever the platform default says; "Turn on" copies it in.
        return { story: own ?? { ...p, enabled: false }, copied: own !== undefined };
      });
  const own: Row[] = o.stories
    .filter((s) => s.preset === null || PRESET_INFO[s.key] === undefined)
    .sort((a, b) => a.name.localeCompare(b.name, "en"))
    .map((story) => ({ story, copied: true }));
  const actions = o.canWrite
    ? html`<div class="lanstage-cluster">
        ${post("new", o.revision, "New storyboard", "secondary")}
        ${post("reset", o.revision, "Reset all to default")}
      </div>`
    : "";
  const fire = crewStories({
    stories: o.stories,
    runs: o.runs,
    items: o.items,
    agenda: o.ctx.items,
    now: o.now,
    canTake: o.canTake,
    back: "storyboards",
    timeZone: o.ctx.event.time_zone,
    settings: o.settings,
    title: "Fire a storyboard",
  });
  const opts = { ctx: o.ctx, canWrite: o.canWrite, revision: o.revision, names: o.names };
  return html`${flash(o.done, o.error)} ${fire} ${actions}
    <p class="lanstage-small lanstage-muted">
      Built-ins become the event's own when first used, so an update never changes them: edit one
      and reset it later, or duplicate it. Turning one on turns off the built-in rule it overlaps,
      for this event.
    </p>
    ${group(
      "Your storyboards",
      "The event's own stories and copies.",
      own,
      o.canWrite
        ? "No storyboards of your own yet. Duplicate a built-in, or start with New storyboard."
        : "No storyboards of the event's own yet.",
      opts,
    )}
    ${GROUPS.map((g) => group(g.title, g.text, presetRows(g.group), "None in this group.", opts))}`;
}
