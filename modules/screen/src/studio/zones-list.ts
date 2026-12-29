/**
 * Zones and layouts' list (#1706, drawings zones-1280 and zones-390): one row per zone, a link,
 * with a small picture of its layout drawn from the layout's own regions (so a theme's layout has
 * one too), the layout's name and its screens; a living zone at the shape it plays now. Beside it
 * "New zone" asks a name only: static/studio-zones.js makes the key from it (studio-zone-key.js).
 * The picture is SVG, placed by attributes: the Studio's CSP refuses inline styles.
 */
import { attrs, emptyState, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { ownLayoutId } from "../compose/box-settings.js";
import { LIVING } from "../compose/layouts-living.js";
import type { Layout } from "../compose/layouts.js";
import type { SeenDevice } from "./help.js";
import { shownZone } from "./help.js";
import { counted } from "./messages.js";
import { STUDIO } from "./views.js";
import type { ViewContext } from "./views.js";
import { labelled } from "./widget-settings.js";
import type { Zone } from "./zone-views.js";

export interface ZonesListData {
  zones: readonly Zone[];
  devices: readonly SeenDevice[];
  /** The event's layouts, the built-ins and the theme's (event-layouts.ts). */
  layouts: readonly Layout[];
  /** The ids of the layouts the theme gives, its own or one in a built-in's place. */
  themeLayouts: ReadonlySet<string>;
  /** A living zone's shape now, as its landscape layout's id, by zone key; One big before any. */
  shapes: ReadonlyMap<string, string>;
}

const ZONES_WRITE = "screen.zones.write";
/** The gap between two boxes of the picture, in grid cells. */
const GAP = 0.08;

const n = (v: number): string => String(Math.round(v * 1000) / 1000);

/** A layout's boxes in miniature: its grid as the view box, a rectangle per region. */
export function layoutPicture(layout: Layout): Html {
  const { columns, rows } = layout.grid;
  const boxes = layout.regions.map(
    ({ area: a }) =>
      html`<rect
        x="${n(a.column - 1 + GAP)}"
        y="${n(a.row - 1 + GAP)}"
        width="${n(a.columns - 2 * GAP)}"
        height="${n(a.rows - 2 * GAP)}"
        rx="0.15"
      />`,
  );
  return html`<svg
    class="lanstage-studio-zones__picture"
    viewBox="0 0 ${columns} ${rows}"
    preserveAspectRatio="none"
    aria-hidden="true"
    focusable="false"
  >
    ${boxes}
  </svg>`;
}

/** What a zone plays: its layout, or a living zone's shape now; and how its row names it. */
function layoutOf(
  c: ViewContext,
  z: Zone,
  d: ZonesListData,
): { layout: Layout | undefined; text: string } {
  const find = (id: string) => d.layouts.find((l) => l.id === id);
  if (z.layout_id === LIVING) {
    const layout = find(d.shapes.get(z.key) ?? "pulse");
    return { layout, text: c.t("shape.living", { shape: layout?.name ?? "" }) };
  }
  const id = ownLayoutId(z.layout_id);
  const layout = find(id);
  const name = layout?.name ?? id;
  return {
    layout,
    text: d.themeLayouts.has(id) ? c.t("zones.theme_layout", { layout: name }) : name,
  };
}

export function zonesView(c: ViewContext, d: ZonesListData): Html {
  const { t } = c;
  const rows = d.zones.map((z) => {
    const { layout, text } = layoutOf(c, z, d);
    const screens = d.devices.filter((x) => shownZone(x, d.devices) === z.key).length;
    return html`<a class="lanstage-list__row" href="${STUDIO}zones/${encodeURIComponent(z.key)}">
      <span class="lanstage-studio-zones__frame">${layout ? layoutPicture(layout) : ""}</span>
      <span class="lanstage-list__main">
        <span class="lanstage-list__title">${z.name}</span>
        <span class="lanstage-list__meta">${text} · ${counted(t, "zones.screens", screens)}</span>
      </span>
      <span class="lanstage-i lanstage-i--right" aria-hidden="true"></span>
    </a>`;
  });
  const writer = c.rights.has(ZONES_WRITE);
  // Who cannot add a zone (an archived event's crew) is not asked to add one.
  const list =
    d.zones.length === 0
      ? writer
        ? emptyState({ icon: "monitor", title: t("zones.empty_title"), text: t("zones.empty_text") }) // prettier-ignore
        : emptyState({ icon: "monitor", title: t("zones.none_title"), text: t("zones.none_text") })
      : html`<nav
          class="lanstage-card lanstage-card--flush lanstage-list"
          aria-label="${t("tab.zones")}"
        >
          ${rows}
        </nav>`;
  const field = html`<input class="lanstage-input" id="lanstage-studio-zone-name" name="name" required maxlength="80" autocomplete="off" />`; // prettier-ignore
  const add = html`<section class="lanstage-card">
    <h2 class="lanstage-card__title">${t("zones.new")}</h2>
    <form
      class="lanstage-form"
      data-new-zone
      ${attrs({ "data-taken": d.zones.map((z) => z.key).join(" ") })}
    >
      ${labelled("lanstage-studio-zone-name", t("zones.new_name"), field, t("zones.new_hint"))}
      <div>
        <button class="lanstage-button lanstage-button--primary" type="submit">
          ${t("zones.add")}
        </button>
      </div>
    </form>
  </section>`;
  return html`<div class="lanstage-studio-zones${writer ? "" : " lanstage-studio-zones--one"}">
    ${list}${writer ? add : ""}
  </div>`;
}
