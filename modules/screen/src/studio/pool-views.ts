/**
 * The zone editor's parts for the pool and the boxes per layout (contracts/screen.md, The pool
 * and Box settings per layout; #923 D3, D12; sheet 01): the layout tabs over the box map, a box's
 * pin, and the zone's pool with a switch per widget.
 */
import { attrs, html } from "@canccu/ui";
import type { Html } from "@canccu/ui";
import { ownLayoutId } from "../compose/box-settings.js";
import type { Layout, LayoutRegion } from "../compose/layouts.js";
import { POOL, POOL_TYPES, boxPixels, fits } from "../compose/pool.js";
import { nameOf } from "./messages.js";
import type { ViewContext } from "./views.js";
import type { Zone } from "./zone-views.js";

/** The layout tabs: the zone's own layout first, then the rest as Studio offers them. */
export function layoutTabs(
  c: ViewContext,
  zone: Zone,
  layouts: readonly Layout[],
  ownId: string,
  editing: string,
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
    const href = own ? "?" : `?edit=${encodeURIComponent(l.id)}`;
    return html`<a
      ${attrs({ class: "canccu-studio-tab", href, "aria-current": l.id === editing ? "page" : undefined, "data-edit-tab": l.id })}
      >${l.name}${set ? html` <span class="canccu-studio-tab__dot" title="${t("editing.set")}">●</span>` : ""}${own ? html`<span class="canccu-small canccu-muted"> · ${t("editing.own")}</span>` : ""}</a
    >`;
  });
  return html`<section class="canccu-card canccu-studio-editing">
    <p class="canccu-overline">${t("editing.title")}</p>
    <nav class="canccu-cluster" aria-label="${t("editing.title")}">${tabs}</nav>
    <p class="canccu-small canccu-muted">${t("editing.hint")}</p>
  </section>`;
}

/** A pool box's pin: one widget among those that fit the box, or none. */
export function pinPart(
  c: ViewContext,
  id: string,
  source: LayoutRegion,
  layout: Layout,
  pin: unknown,
): Html {
  const { t } = c;
  const box = boxPixels(source.area, layout);
  const types = [...new Set(POOL.filter((p) => fits(p, box)).map((p) => p.widget))];
  const current =
    typeof pin === "object" && pin !== null ? String((pin as { widget?: unknown }).widget) : "";
  const f = `canccu-studio-r-${id}-pin`;
  // A pin set through the API may be a type that does not fit the box: it stays an option, so a
  // save never drops it; its stored entry (props too) is kept as is while it stays selected.
  const stored = typeof pin === "object" && pin !== null && current !== "" ? pin : null;
  const options = ["", ...new Set([...types, ...(stored ? [current] : [])])].map(
    (type) =>
      html`<option ${attrs({ value: type, selected: type === current })}>
        ${type === "" ? t("zone.pin_none") : nameOf(t, "widget", type)}
      </option>`,
  );
  return html`<div class="canccu-field">
    <label class="canccu-field__label" for="${f}">${t("zone.pin")}</label>
    <select
      class="canccu-input"
      id="${f}"
      name="pin"
      data-pin
      ${attrs({ "data-stored": stored ? JSON.stringify(stored) : undefined })}
    >
      ${options}
    </select>
    <p class="canccu-field__hint">${t("zone.pin_hint")}</p>
  </div>`;
}

/** The zone's pool: a switch per widget type, on unless the zone leaves it out. */
export function poolCard(c: ViewContext, zone: Zone): Html {
  const { t } = c;
  const rows = POOL_TYPES.map((type) => {
    const min = POOL.find((p) => p.widget === type)?.min;
    const f = `canccu-studio-pool-${type}`;
    const size = min === undefined ? "" : `${String(min.width)} × ${String(min.height)}`;
    return html`<li class="canccu-studio-pool__row">
      <input
        class="canccu-check"
        type="checkbox"
        id="${f}"
        name="pool_widget"
        ${attrs({ value: type, checked: !zone.pool.exclude.includes(type) })}
      />
      <label class="canccu-field__label" for="${f}">${nameOf(t, "widget", type)}</label>
      <span class="canccu-small canccu-muted">${t("pool.fits", { size })}</span>
    </li>`;
  });
  return html`<section class="canccu-card canccu-studio-pool" data-pool>
    <h2 class="canccu-card__title">${t("pool.title")}</h2>
    <p class="canccu-small canccu-muted">${t("pool.hint")}</p>
    <ul class="canccu-grid canccu-studio-pool__list">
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
