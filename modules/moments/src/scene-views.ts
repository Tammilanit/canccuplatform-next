/**
 * Studio → Moments → Scenes (#1705, the accepted drawings scenes-1280 and scenes-390) and the scene
 * on On air (mockup 14): server-drawn, `packages/ui` classes. One top card says what is on, where
 * and since when, with the crew button and the days' bars; below, the list, and the chosen scene's
 * editor beside it on a PC or on a page of its own on a phone. The bars are SVG, as the pages' CSP
 * allows no inline style.
 */
import type { Html } from "@lanstage/ui";
import { attrs, html, notice, undoAttrs } from "@lanstage/ui";
import type { LayoutChoice } from "./cues/screen.js";
import { dayText } from "./plain-names.js";
import { PREFIX, formKey } from "./page-kit.js";
import type { ZoneName } from "./page-kit.js";
import type { DayBands } from "./scene-eval.js";
import { editorView } from "./scene-editor.js";
import { kindWords, thenWords, whenWords } from "./scene-words.js";
import { crewMinutes } from "./scenes.js";
import type { Scene } from "./scenes.js";

export interface ZoneSceneView {
  zone_key: string;
  scene_key: string | null;
  since: string;
  why: string;
}
export interface CrewView {
  scene_key: string;
  zones: string[];
  until: string;
}

const clock = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(
    Date.parse(iso),
  );

/** The scenes' crew buttons: "Peak now" for one that is off, "End Peak" for the one pressed. */
export function crewButtons(scenes: readonly Scene[], crew: CrewView | null, from: string): Html {
  const buttons = scenes
    .filter((s) => crewMinutes(s) !== null)
    .map((s) => {
      const on = crew?.scene_key === s.key;
      return html`<form method="post" action="${PREFIX}scenes/${s.key}/take">
        ${formKey()}<input type="hidden" name="from" value="${from}" />
        <button
          class="lanstage-button ${on ? "lanstage-button--secondary" : "lanstage-button--primary"}"
          type="submit"
        >
          ${on ? `End ${s.name}` : `${s.name} now`}
        </button>
      </form>`;
    });
  return html`<div class="moments-crew__buttons">${buttons}</div>`;
}

/** Each zone's scene for On air: what holds, since when and why. */
export function onAirScenes(
  zones: readonly ZoneSceneView[],
  scenes: readonly Scene[],
  timeZone: string,
  zoneName: ZoneName,
): Html {
  if (zones.length === 0) return html``;
  const name = (key: string | null) =>
    key === null ? "None (the day's phase)" : (scenes.find((s) => s.key === key)?.name ?? key);
  return html`<ul class="moments-scenes-now">
    ${zones.map(
      (z) =>
        html`<li>
          <span class="lanstage-badge lanstage-badge--plain">${zoneName(z.zone_key)}</span>
          <strong>Scene: ${name(z.scene_key)}</strong>
          <span class="lanstage-small lanstage-muted"
            >since ${clock(z.since, timeZone)} · ${z.why}</span
          >
        </li>`,
    )}
  </ul>`;
}

function bands(days: readonly DayBands[], scenes: readonly Scene[]): Html {
  const index = (key: string) => scenes.findIndex((s) => s.key === key) % 6;
  const minutes = (clockText: string) =>
    Number(clockText.slice(0, 2)) * 60 + Number(clockText.slice(3, 5));
  const name = (key: string) => scenes.find((s) => s.key === key)?.name ?? key;
  const rows = days.map(
    (d) =>
      html`<div class="moments-bands__row">
        <span class="lanstage-small">${dayText(d.date)}</span>
        <svg
          class="moments-bands__bar"
          viewBox="0 0 1440 20"
          preserveAspectRatio="none"
          role="img"
          aria-label="${d.bands.map((b) => `${b.from}–${b.to} ${name(b.scene)}`).join(", ")}"
        >
          ${d.bands.map(
            (b) =>
              html`<rect
                class="moments-band moments-band--${index(b.scene)}"
                x="${minutes(b.from)}"
                y="0"
                width="${minutes(b.to) - minutes(b.from)}"
                height="20"
                ><title>${b.from}–${b.to}: ${name(b.scene)}</title></rect
              >`,
          )}
        </svg>
      </div>`,
  );
  const legend = scenes.map(
    (s, i) =>
      html`<span class="moments-legend"
        ><svg viewBox="0 0 10 10" aria-hidden="true">
          <rect class="moments-band moments-band--${i % 6}" width="10" height="10" /></svg
        >${s.name}</span
      >`,
  );
  return html`<div class="moments-bands">
    ${rows.length === 0 ? html`<p class="lanstage-muted">No days to show.</p>` : rows}
    <p class="lanstage-cluster lanstage-small lanstage-muted moments-bands__legend">${legend}</p>
  </div>`;
}

/** "Main hall and Entrance", "Main hall, Café and Entrance". */
const andList = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

/**
 * What is on now: "Now: Daytime / In Main hall and Entrance, since 14:47" when every zone has one
 * scene, else one line per scene with its zones.
 */
function nowLines(o: PageInput): Html {
  const groups = new Map<string, ZoneSceneView[]>();
  for (const z of o.now) {
    const key = z.scene_key ?? "";
    groups.set(key, [...(groups.get(key) ?? []), z]);
  }
  const name = (key: string) =>
    key === "" ? "The day's own look" : (o.scenes.find((s) => s.key === key)?.name ?? key);
  const where = (zones: readonly ZoneSceneView[]) => {
    const since = zones.map((z) => z.since).sort()[0] ?? "";
    return `${andList(zones.map((z) => o.zoneName(z.zone_key)))}, since ${clock(since, o.timeZone)}`;
  };
  const entries = [...groups];
  if (entries.length === 0)
    return html`<h2 class="lanstage-card__title">Now</h2>
      <p class="lanstage-small lanstage-muted">No zone has a scene yet.</p>`;
  if (entries.length === 1) {
    const [key, zones] = entries[0] as [string, ZoneSceneView[]];
    return html`<h2 class="lanstage-card__title">Now: ${name(key)}</h2>
      <p class="lanstage-small lanstage-muted">In ${where(zones)}</p>`;
  }
  return html`<h2 class="lanstage-card__title">Now</h2>
    <ul class="moments-now">
      ${entries.map(
        ([key, zones]) =>
          html`<li>
            <strong>${name(key)}</strong>
            <span class="lanstage-small lanstage-muted">in ${where(zones)}</span>
          </li>`,
      )}
    </ul>`;
}

function topCard(o: PageInput): Html {
  // The bars follow one zone's run of show; a second zone gets its own bars by a link.
  const chartZones =
    o.zones.length < 2
      ? ""
      : html`<nav class="lanstage-chips moments-bands__zones" aria-label="Bars for">
          ${o.zones.map((z) => html`<a class="lanstage-chip" href="${PREFIX}scenes?zone=${encodeURIComponent(z)}" ${z === o.chartZone ? html` aria-current="true"` : ""}>${o.zoneName(z)}</a>`)}
        </nav>`;
  return html`<section class="lanstage-card moments-scenes-top" aria-label="Now">
    <div class="moments-scenes-top__head">
      <div>${nowLines(o)}</div>
      ${o.canTake ? crewButtons(o.scenes, o.crew, "scenes") : ""}
    </div>
    ${bands(o.days, o.scenes)} ${chartZones}
  </section>`;
}

function listView(o: PageInput): Html {
  const on = new Set(o.now.map((z) => z.scene_key));
  const kindName = (k: string) => o.kinds?.find((x) => x.key === k)?.name ?? kindWords(k);
  const move = (s: Scene, by: -1 | 1, label: string, aria: string) =>
    html`<form method="post" action="${PREFIX}scenes/move">
      <input type="hidden" name="key" value="${s.key}" /><input
        type="hidden"
        name="by"
        value="${by}"
      /><input type="hidden" name="revision" value="${o.revision}" />
      <button class="moments-scene-order__step" type="submit" aria-label="${aria}">${label}</button>
    </form>`;
  const rows = o.scenes.map((s, i) => {
    const chosen = o.edit !== null && !o.editNew && o.edit.key === s.key;
    const main = html`<span class="lanstage-list__main">
      <span class="lanstage-list__title"
        >${s.name}${on.has(s.key) ? html` <span class="lanstage-badge lanstage-badge--ok">On now</span>` : ""}</span
      >
      <span class="lanstage-list__meta">${whenWords(s, kindName)}</span>
      ${o.canWrite ? "" : html`<span class="lanstage-list__meta">${thenWords(s)}</span>`}
    </span>`;
    return html`<li
      class="lanstage-list__row moments-scene-row${chosen ? " moments-scene-row--chosen" : ""}"
      id="scene-${s.key}"
    >
      ${
        o.canWrite
          ? html`<div class="moments-scene-order">
              ${i > 0 ? move(s, -1, "▲", `Move ${s.name} up`) : html`<span class="moments-scene-order__step" aria-hidden="true"></span>`}
              ${i < o.scenes.length - 1 ? move(s, 1, "▼", `Move ${s.name} down`) : html`<span class="moments-scene-order__step" aria-hidden="true"></span>`}
            </div>`
          : ""
      }
      ${
        o.canWrite
          ? html`<a
              class="moments-scene-row__main"
              ${attrs({ href: `${PREFIX}scenes?edit=${encodeURIComponent(s.key)}`, "aria-current": chosen ? "true" : undefined })}
            >
              ${main}
              <span class="moments-scene-row__go" aria-hidden="true">›</span>
            </a>`
          : // A reader has no editor to open: the row says what the scene changes instead.
            html`<div class="moments-scene-row__main">${main}</div>`
      }
    </li>`;
  });
  const reset = o.canWrite
    ? html`<form${attrs({ method: "post", action: `${PREFIX}scenes/reset`, class: "moments-scenes-list__foot", ...undoAttrs("Scenes reset to default") })}>
        <input type="hidden" name="revision" value="${o.revision}" />
        <button class="lanstage-button lanstage-button--ghost lanstage-button--sm" type="submit">
          Reset to default
        </button>
      </form>`
    : "";
  return html`<section
    class="lanstage-card lanstage-card--flush moments-scenes-list"
    aria-labelledby="scenes-title"
  >
    <div class="moments-scenes-list__head">
      <div>
        <h2 class="lanstage-card__title" id="scenes-title">Scenes</h2>
        <p class="lanstage-small lanstage-muted">The first one that fits is on.</p>
      </div>
      ${o.canWrite ? html`<a class="lanstage-button lanstage-button--secondary" href="${PREFIX}scenes?new=1">+ New</a>` : ""}
    </div>
    <ol class="lanstage-list">
      ${rows}
    </ol>
    ${reset}
  </section>`;
}

interface PageInput {
  scenes: readonly Scene[];
  revision: number;
  /** The revision the editor's form was opened at, after a round trip; else `revision`. */
  editRevision?: number | undefined;
  zones: readonly string[];
  now: readonly ZoneSceneView[];
  crew: CrewView | null;
  days: readonly DayBands[];
  chartZone: string;
  /** The scene the editor shows: a stored one, or the draft of a round trip or of "New". */
  edit: Scene | null;
  /** The editor's scene is not saved yet. */
  editNew?: boolean;
  canWrite: boolean;
  canTake: boolean;
  timeZone: string;
  zoneName: ZoneName;
  /** The event's kinds; null while the agenda does not answer, absent in tests that need none. */
  kinds?: readonly { key: string; name: string }[] | null;
  /** The layouts Studio offers; null while Screen does not answer. */
  layouts?: readonly LayoutChoice[] | null;
  done?: string | undefined;
  error?: string | undefined;
}

export function scenesPageView(input: PageInput): Html {
  const o = { ...input, editNew: input.editNew ?? false, kinds: input.kinds ?? null };
  const flash = o.error
    ? notice({ kind: "down", title: "Not saved", text: o.error })
    : o.done
      ? notice({ kind: "ok", title: o.done })
      : "";
  const editing = o.edit !== null && o.canWrite;
  const editor =
    o.edit === null || !o.canWrite
      ? ""
      : html`<div class="moments-scenes-edit">
          <a class="lanstage-crumb moments-scenes-back" href="${PREFIX}scenes">‹ Scenes</a>
          ${editorView(o.edit, {
            zones: o.zones,
            zoneName: o.zoneName,
            revision: o.editRevision ?? o.revision,
            kinds: o.kinds,
            layouts: input.layouts === undefined ? [] : input.layouts,
            isNew: o.editNew,
          })}
        </div>`;
  // On a phone the editor is a page of its own (scene-390): scenes.css hides the rest and the
  // page's head while `--editing`, and the back link leads to the list.
  return html`<div class="moments-scenes-page${editing ? " moments-scenes-page--editing" : ""}">
    ${flash} ${topCard(o)}
    <div class="moments-scenes-split">${listView(o)} ${editor}</div>
  </div>`;
}
