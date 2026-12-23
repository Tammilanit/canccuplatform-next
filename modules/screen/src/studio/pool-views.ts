/**
 * The zone editor's parts for the pool and the boxes per layout (contracts/screen.md, The pool
 * and Box settings per layout; #923 D3, D12; sheet 01): the summary line, the layout tabs, a box's
 * three ways (automatic, a pin, its own list) with what fits it, and the zone's pool, a row and a
 * switch per widget with what it is doing now.
 */
import { shapeWords } from "./shape-words.js";
import { attrs, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { ownLayoutId } from "../compose/box-settings.js";
import type { Area, Layout, LayoutRegion, Role } from "../compose/layouts.js";
import { POOL, POOL_TYPES, boxPixels, fits, poolBox } from "../compose/pool.js";
import { counted, nameOf } from "./messages.js";
import type { ViewContext } from "./views.js";
import type { EditorLive, LayoutSwitch } from "./zone-live.js";
import type { Zone } from "./zone-views.js";

export type BoxMode = "auto" | "pin" | "own";

const switchText = (c: ViewContext, s: LayoutSwitch): string =>
  s.kind === "scene"
    ? c.t("editing.scene", { scene: s.text })
    : s.text === ""
      ? c.t("editing.window_item")
      : c.t("editing.window", { times: s.text });

/** The line under the zone's name: its screens, its layout and what switches it to another. */
export function summaryLine(
  c: ViewContext,
  zone: Zone,
  layouts: readonly Layout[],
  screens: number,
  live: EditorLive,
): string {
  const { t } = c;
  const name = (id: string) => layouts.find((l) => l.id === id)?.name ?? id;
  const parts = [
    counted(t, "zones.screens", screens),
    live.shape === null
      ? t("zone.summary_layout", { layout: name(ownLayoutId(zone.layout_id)) })
      : shapeWords(c, live.shape, name),
    ...live.switches.map((s) =>
      s.kind === "scene"
        ? t("zone.summary_scene", { scene: s.text, layout: name(s.layout) })
        : s.text === ""
          ? t("zone.summary_window_item", { layout: name(s.layout) })
          : t("zone.summary_window", { layout: name(s.layout), times: s.text }),
    ),
  ];
  return parts.join(" · ");
}

/** The layout tabs as cards on one row: the zone's own first, each with what draws it. */
export function layoutTabs(
  c: ViewContext,
  zone: Zone,
  layouts: readonly Layout[],
  ownId: string,
  editing: Layout,
  live: EditorLive,
): Html {
  const { t } = c;
  const ordered = [
    ...layouts.filter((l) => l.id === ownId),
    ...layouts.filter((l) => l.id !== ownId),
  ];
  const tabs = ordered.map((l) => {
    const own = l.id === ownId;
    const set = own
      ? Object.keys(zone.regions).length > 0
      : Object.keys(zone.regions_by_layout[l.id] ?? {}).length > 0;
    const why = live.switches.find((s) => s.layout === l.id);
    const sub = own
      ? t("editing.own")
      : why
        ? switchText(c, why)
        : l.aspect === "9:16"
          ? t("editing.portrait")
          : "";
    return html`<a
      ${attrs({ class: "lanstage-studio-tab", href: own ? "?" : `?edit=${encodeURIComponent(l.id)}`, "aria-current": l.id === editing.id ? "page" : undefined, "data-edit-tab": l.id })}
      ><span class="lanstage-studio-tab__name"
        >${l.name}${set ? html`<span class="lanstage-studio-tab__dot" title="${t("editing.set")}" aria-label="${t("editing.set")}">●</span>` : ""}</span
      >${sub === "" ? "" : html`<span class="lanstage-studio-tab__sub">${sub}</span>`}</a
    >`;
  });
  return html`<section class="lanstage-studio-editing" aria-label="${t("editing.title")}">
    <div class="lanstage-studio-editing__row">
      <span class="lanstage-studio-editing__label">${t("editing.title")}</span>
      <nav class="lanstage-studio-tabs" aria-label="${t("editing.title")}">${tabs}</nav>
    </div>
    <p class="lanstage-small lanstage-muted">${t("editing.hint", { layout: editing.name })}</p>
  </section>`;
}

/** The pool widget types that fit a box of `area` on `layout`, in the catalogue's order. */
export const fittingTypes = (area: Area, layout: Layout): string[] => {
  const box = boxPixels(area, layout);
  return [...new Set(POOL.filter((p) => fits(p, box)).map((p) => p.widget))];
};

/**
 * Whether a box offers the three ways: one that would take the pool without a list of its own
 * (not the header, the ticker or the venue rail) and that some pool widget fits at `area`, the
 * box as the screens draw it (resized or the layout's): one too small plays the layout's list.
 */
export const offersPool = (
  source: LayoutRegion | undefined,
  role: Role | null,
  settings: Record<string, unknown>,
  layout: Layout,
  area: Area | undefined,
): boolean =>
  source !== undefined &&
  poolBox(source, role, { ...settings, widgets: undefined }) &&
  fittingTypes(area ?? source.area, layout).length > 0;

export const modeOf = (settings: Record<string, unknown>): BoxMode =>
  Array.isArray(settings.widgets)
    ? "own"
    : typeof settings.pin === "object" && settings.pin !== null
      ? "pin"
      : "auto";

/** A box's three ways as radio cards, the pin's picker inside its card (sheet 01). */
export function modesPart(
  c: ViewContext,
  id: string,
  types: readonly string[],
  settings: Record<string, unknown>,
): Html {
  const { t } = c;
  const mode = modeOf(settings);
  const pin = settings.pin;
  const current =
    typeof pin === "object" && pin !== null ? String((pin as { widget?: unknown }).widget) : "";
  const f = `lanstage-studio-r-${id}`;
  // A pin set through the API may be a type that does not fit the box: it stays an option, so a
  // save never drops it; its stored entry (props too) is kept as is while it stays selected.
  const stored = current === "" ? null : pin;
  const options = [...new Set([...types, ...(stored ? [current] : [])])].map(
    (type) =>
      html`<option ${attrs({ value: type, selected: type === current })}>
        ${nameOf(t, "widget", type)}
      </option>`,
  );
  const card = (value: BoxMode, extra: Html | string = "") =>
    html`<div class="lanstage-studio-mode">
      <input
        class="lanstage-studio-mode__radio"
        type="radio"
        ${attrs({ id: `${f}-${value}`, name: `mode_${id}`, value, checked: mode === value, "data-mode": value })}
      /><label class="lanstage-studio-mode__text" for="${f}-${value}"
        ><span class="lanstage-studio-mode__name">${t(`mode.${value}`)}</span
        ><span class="lanstage-small lanstage-muted">${t(`mode.${value}_hint`)}</span></label
      >${extra}
    </div>`;
  const picker = html`<select
    class="lanstage-input lanstage-studio-mode__pick"
    name="pin"
    data-pin
    ${attrs({ "aria-label": t("mode.pin_widget"), "data-stored": stored ? JSON.stringify(stored) : undefined })}
  >
    ${options}
  </select>`;
  return html`<fieldset class="lanstage-studio-modes" data-modes>
    <legend class="lanstage-field__label">${t("mode.title")}</legend>
    ${card("auto")}${card("pin", picker)}${card("own")}
  </fieldset>`;
}

/** The chips shown at once; the rest open from a "+N" chip, as sheet 01 draws them. */
const SHOWN_FITS = 4;

/** What fits the box as chips, then what does not and the size it needs. */
export function fitsPart(c: ViewContext, area: Area, layout: Layout): Html {
  const { t } = c;
  const chips = (list: readonly string[]) =>
    list.map((type) => html`<span class="lanstage-chip">${nameOf(t, "widget", type)}</span>`);
  const types = fittingTypes(area, layout);
  const not = POOL_TYPES.filter((type) => !types.includes(type)).map((type) => {
    const min = POOL.find((p) => p.widget === type)?.min ?? { width: 0, height: 0 };
    const size = `${String(min.width)} × ${String(min.height)}`;
    return t("fits.not", { widget: nameOf(t, "widget", type), size });
  });
  return html`<div class="lanstage-studio-fits" data-fits>
    <span class="lanstage-field__label">${t("fits.title")}</span>
    ${
      types.length === 0
        ? html`<p class="lanstage-field__hint">${t("fits.none")}</p>`
        : html`<div class="lanstage-studio-fits__chips">
            ${chips(types.slice(0, SHOWN_FITS))}${
              types.length > SHOWN_FITS
                ? html`<details class="lanstage-studio-fits__more">
                    <summary class="lanstage-chip">+${types.length - SHOWN_FITS}</summary>
                    ${chips(types.slice(SHOWN_FITS))}
                  </details>`
                : ""
            }
          </div>`
    }
    ${not.length === 0 ? "" : html`<p class="lanstage-field__hint">${not.join(" ")}</p>`}
  </div>`;
}

/** The size class of a pool widget, from the smallest box it suits at 1080p. */
const sizeOf = (min: { width: number; height: number }): string =>
  min.height <= 240 ? "small" : min.width <= 480 ? "medium" : min.width <= 960 ? "large" : "hero";

/** A pool widget's pin in any layout of the zone, as "Dashboard's Hero", or null. */
function pinnedIn(c: ViewContext, zone: Zone, layouts: readonly Layout[], type: string) {
  const own = ownLayoutId(zone.layout_id);
  const all = [[own, zone.regions] as const, ...Object.entries(zone.regions_by_layout)];
  for (const [layoutId, regions] of all) {
    for (const [id, s] of Object.entries(regions)) {
      const pin = (s as { pin?: { widget?: unknown } }).pin;
      if (pin?.widget === type && !Array.isArray((s as { widgets?: unknown }).widgets)) {
        const layout = layouts.find((l) => l.id === layoutId)?.name ?? layoutId;
        return { layout, box: nameOf(c.t, "region", id) };
      }
    }
  }
  return null;
}

/** What a pool widget is doing now, and the look its words take. */
function nowOf(
  c: ViewContext,
  zone: Zone,
  layouts: readonly Layout[],
  live: EditorLive,
  type: string,
): [string, string] {
  const { t } = c;
  if (zone.pool.exclude.includes(type)) return [t("pool.now.off"), "off"];
  const now = live.now[type];
  if (now?.kind === "showing") return [t("pool.now.showing", now), "showing"];
  const pinned = pinnedIn(c, zone, layouts, type);
  if (pinned !== null) return [t("pool.now.pinned", pinned), "pinned"];
  if (now?.kind === "news")
    return [
      now.minutes === 0 ? t("pool.now.news_just") : t("pool.now.news", { minutes: now.minutes }),
      "news",
    ];
  if (now?.kind === "empty")
    return [
      t("pool.now.empty", { reason: t(`pool.empty.${type}` as "pool.empty.photo") }),
      "empty",
    ];
  return [t("pool.now.in"), "in"];
}

/** The zone's pool: a row per widget type, on unless the zone leaves it out. */
export function poolCard(
  c: ViewContext,
  zone: Zone,
  layouts: readonly Layout[],
  live: EditorLive,
): Html {
  const { t } = c;
  const rows = POOL_TYPES.map((type) => {
    const min = POOL.find((p) => p.widget === type)?.min ?? { width: 0, height: 0 };
    const f = `lanstage-studio-pool-${type}`;
    const name = nameOf(t, "widget", type);
    const [now, look] = nowOf(c, zone, layouts, live, type);
    return html`<li class="lanstage-studio-pool__row">
      <span class="lanstage-studio-pool__text"
        ><label class="lanstage-studio-pool__name" for="${f}">${name}</label
        ><span class="lanstage-studio-pool__now lanstage-studio-pool__now--${look}"
          >${now}</span
        ></span
      ><span class="lanstage-studio-pool__size"
        >${t(`pool.size.${sizeOf(min)}` as "pool.size.small")}</span
      ><input
        class="lanstage-switch"
        type="checkbox"
        role="switch"
        id="${f}"
        name="pool_widget"
        ${attrs({ value: type, checked: !zone.pool.exclude.includes(type), "aria-label": t("pool.switch", { widget: name }) })}
      />
    </li>`;
  });
  return html`<section class="lanstage-studio-pool" data-pool>
    <div class="lanstage-studio-pool__head">
      <h2 class="lanstage-card__title">${t("pool.title")}</h2>
      <p class="lanstage-small lanstage-muted">${t("pool.hint")}</p>
    </div>
    <ul class="lanstage-grid lanstage-studio-pool__list">
      ${rows}
    </ul>
  </section>`;
}

/** The layout a tab names, when it is not the zone's own; null edits the zone's own. */
export function editedLayout(
  zone: Zone,
  layouts: readonly Layout[],
  asked: unknown,
): string | null {
  const id = layouts.find((l) => l.id === asked)?.id;
  return id === undefined || id === ownLayoutId(zone.layout_id) ? null : id;
}
