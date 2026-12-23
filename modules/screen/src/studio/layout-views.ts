/**
 * Screen studio → Zones and layouts (#405; v8 sheet 10, the lower frames): the zone tabs, the
 * layout gallery, the layout's boxes drawn to scale with the chosen box's size and Hide, and for
 * Dashboard the hero role. Places are set by static/studio-layout.js from `data-area` (the CSP
 * allows no inline style); its geometry is static/studio-boxes.js.
 */
import { attrs, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { Area, Layout } from "../compose/layouts.js";
import { waitsWhileEmpty } from "../compose/build.js";
import { hasStatisticsBoxes } from "../compose/waiting.js";
import { LIVING } from "../compose/layouts-living.js";
import { STUDIO } from "./views.js";
import type { ViewContext } from "./views.js";

/** A region of the zone as a box on the layout's grid; no `layoutArea`: kept for another layout. */
export interface BoxInfo {
  id: string;
  label: string;
  shows: string;
  /** Where it is drawn: the zone's own area, else the layout's. */
  area: Area | undefined;
  layoutArea: Area | undefined;
  layer: number;
  hidden: boolean;
  /** A header, ticker or backdrop: never the hero's box, and never grown into a hidden box. */
  frame: boolean;
}

const gridArea = (a: Area): string => `${a.row} / ${a.column} / span ${a.rows} / span ${a.columns}`;
const gridOf = (layout: Layout): string => `${layout.grid.columns} ${layout.grid.rows}`;

export function zoneTabs(
  c: ViewContext,
  zones: readonly { key: string; name: string }[],
  current: string,
): Html {
  return html`<nav class="lanstage-studio-zonetabs" aria-label="${c.t("zone.tabs")}">
    ${zones.map(
      (z) =>
        html`<a
          ${attrs({ href: `${STUDIO}zones/${encodeURIComponent(z.key)}`, "aria-current": z.key === current ? "page" : undefined })}
          >${z.name}</a
        >`,
    )}
  </nav>`;
}

/** A layout's boxes in miniature, at its own shape. */
const thumb = (layout: Layout): Html =>
  html`<span
    class="lanstage-studio-lay${layout.aspect === "9:16" ? " lanstage-studio-lay--portrait" : ""}"
    data-grid="${gridOf(layout)}"
    aria-hidden="true"
    >${layout.regions.map((r) => html`<i data-area="${gridArea(r.area)}"></i>`)}</span
  >`;

/**
 * Thumbnails of the built-ins and the theme's layouts; picking one redraws the editor with it. A
 * layout with statistics boxes says they come from the Discord bot, and, once picked, where their
 * space goes until then, while the zone's `regions` leave a box waiting (contracts/screen.md,
 * Boxes waiting for their source).
 */
export function layoutGallery(
  c: ViewContext,
  layouts: readonly Layout[],
  current: string,
  regions: Record<string, Record<string, unknown>>,
  /** A held zone's Let go (shape-words.ts). */
  letGo: readonly Html[] = [],
): Html {
  const { t } = c;
  const picked = layouts.find((l) => l.id === current);
  return html`<section class="lanstage-card">
    <h2 class="lanstage-card__title">${t("layout.title")}</h2>
    <p class="lanstage-card__desc">${t("layout.desc")}</p>
    ${letGo.length > 0 ? html`<div class="lanstage-cluster">${letGo}</div>` : ""}
    <div class="lanstage-grid lanstage-grid--tile lanstage-studio-laypick">
      ${layouts.map(
        (l) =>
          html`<a
            class="lanstage-studio-laypick__item"
            ${attrs({ href: `?layout=${encodeURIComponent(l.id)}`, "data-layout-pick": l.id, "aria-current": l.id === current ? "true" : undefined, "aria-label": t("layout.pick", { layout: l.name }) })}
            >${thumb(l)}<span class="lanstage-studio-laypick__name">${l.name}</span>${
              l.id === LIVING
                ? html`<span class="lanstage-studio-laypick__note"
                    >${t("layout.living_note")}</span
                  >`
                : hasStatisticsBoxes(l)
                  ? html`<span class="lanstage-studio-laypick__note"
                      >${t("layout.statistics")}</span
                    >`
                  : ""
            }</a
          >`,
      )}
    </div>
    ${
      picked?.regions.some((r) => waitsWhileEmpty(r, regions))
        ? html`<p class="lanstage-field__hint" data-statistics-note>
            ${t("layout.statistics_waiting", { layout: picked.name })}
          </p>`
        : ""
    }
  </section>`;
}

const HANDLES = ["left", "right", "top", "bottom"] as const;

function box(c: ViewContext, b: BoxInfo, picked: string | undefined): Html {
  const data =
    b.area === undefined
      ? {}
      : {
          "data-area": gridArea(b.area),
          "data-box": JSON.stringify({
            area: b.area,
            layoutArea: b.layoutArea,
            layer: b.layer,
            frame: b.frame,
            hidden: b.hidden,
          }),
        };
  return html`<button
    type="button"
    class="lanstage-studio-map__region"
    ${attrs({ "data-pick": b.id, "aria-pressed": b.id === picked ? "true" : "false", hidden: b.hidden, "data-frame": b.frame, ...data })}
  >
    <span class="lanstage-studio-map__name">${b.label}</span
    ><span class="lanstage-studio-map__shows" data-shows>${b.shows}</span>${
      b.area === undefined
        ? ""
        : HANDLES.map(
            (edge) =>
              html`<span
                class="lanstage-studio-handle lanstage-studio-handle--${edge}"
                data-edge="${edge}"
                title="${c.t("boxes.handle", { box: b.label })}"
                aria-hidden="true"
              ></span>`,
          )
    }
  </button>`;
}

/** The layout's boxes to scale; a region the zone keeps for another layout follows the grid. */
export function boxesCard(
  c: ViewContext,
  boxes: readonly BoxInfo[],
  layout: Layout,
  picked: string | undefined,
): Html {
  const { t } = c;
  // A region the zone keeps for another layout has no place on this grid: it follows it.
  const placed = boxes.filter((b) => b.area !== undefined);
  const kept = boxes.filter((b) => b.area === undefined);
  const portrait = layout.aspect === "9:16";
  return html`<section class="lanstage-card">
    <h2 class="lanstage-card__title">${t("boxes.title")}</h2>
    <p class="lanstage-card__desc lanstage-studio-desk">${t("boxes.desc")}</p>
    <p class="lanstage-card__desc lanstage-studio-phone">${t("boxes.desc_phone")}</p>
    <div
      class="lanstage-studio-map lanstage-studio-boxes${portrait ? " lanstage-studio-map--portrait" : ""}"
      data-grid="${gridOf(layout)}"
      data-boxes
    >
      ${placed.map((b) => box(c, b, picked))}
    </div>
    ${
      kept.length === 0
        ? ""
        : html`<div class="lanstage-studio-hidden">
            <p class="lanstage-overline">${t("boxes.kept")}</p>
            ${kept.map((b) => box(c, b, picked))}
          </div>`
    }
    <div
      class="lanstage-studio-hidden"
      data-hidden-boxes
      ${attrs({ hidden: !boxes.some((b) => b.hidden) })}
    >
      <p class="lanstage-overline">${t("boxes.hidden")}</p>
      ${boxes
        .filter((b) => b.area !== undefined)
        .map(
          (b) =>
            html`<button
              class="lanstage-button lanstage-button--secondary lanstage-button--sm"
              type="button"
              ${attrs({ "data-show-box": b.id, hidden: !b.hidden })}
            >
              ${t("boxes.show", { box: b.label })}
            </button>`,
        )}
    </div>
    <button
      class="lanstage-button lanstage-button--danger-ghost lanstage-button--sm"
      type="button"
      data-boxes-reset
    >
      ${t("boxes.reset")}
    </button>
  </section>`;
}

/** The chosen box's Size and Hide, inside its region detail. */
export function boxPart(c: ViewContext, b: BoxInfo, layout: Layout): Html {
  const { t } = c;
  const grid = { columns: layout.grid.columns, rows: layout.grid.rows };
  const id = `lanstage-studio-r-${b.id}-hide`;
  const size = (how: string) =>
    html`<button
      class="lanstage-button lanstage-button--secondary lanstage-button--sm"
      type="button"
      data-size="${how}"
    >
      ${t(`box.${how}` as "box.wider")}
    </button>`;
  return html`<div class="lanstage-field">
      <span class="lanstage-field__label">${t("box.size")}</span>
      <div class="lanstage-cluster">
        ${size("narrower")}${size("wider")}${size("shorter")}${size("taller")}
      </div>
      <p class="lanstage-field__hint lanstage-studio-desk">${t("box.size_hint", grid)}</p>
      <p class="lanstage-field__hint lanstage-studio-phone">${t("box.size_hint_phone", grid)}</p>
    </div>
    <div class="lanstage-field lanstage-field--check">
      <input
        class="lanstage-check"
        type="checkbox"
        id="${id}"
        data-box-hide
        ${attrs({ checked: b.hidden })}
      />
      <label class="lanstage-field__label" for="${id}">${t("box.hide")}</label>
      <p class="lanstage-field__hint">${t("box.hide_hint")}</p>
    </div>`;
}

/** Dashboard's hero role (`hero_region`) and "Grow for a showcase" (sheet 10, last frame). */
export function heroCard(
  c: ViewContext,
  boxes: readonly BoxInfo[],
  layout: Layout,
  zone: { name: string; hero_region: string | null; grow_for_showcase: boolean },
): Html {
  const { t } = c;
  const holder = zone.hero_region ?? "hero";
  const offered = boxes.filter((b) => b.area !== undefined && !b.frame);
  const f = "lanstage-studio-grow";
  return html`<section class="lanstage-card" data-hero-card>
    <p class="lanstage-overline">${t("hero.overline", { layout: layout.name, zone: zone.name })}</p>
    <h2 class="lanstage-card__title">${t("hero.title")}</h2>
    <div class="lanstage-studio-map lanstage-studio-hero" data-grid="${gridOf(layout)}">
      ${offered.map(
        (b) =>
          html`<button
            type="button"
            class="lanstage-studio-map__region"
            ${attrs({ "data-hero": b.id, "data-area": gridArea(b.area as Area), "aria-pressed": b.id === holder ? "true" : "false", hidden: b.hidden })}
          >
            <span class="lanstage-studio-map__name">${b.label}</span
            ><span class="lanstage-studio-map__shows" data-hero-role>${t("hero.role")}</span>
          </button>`,
      )}
    </div>
    <p class="lanstage-field__hint">${t("hero.hint")}</p>
    <div class="lanstage-field lanstage-field--check">
      <input
        class="lanstage-check"
        type="checkbox"
        id="${f}"
        name="grow_for_showcase"
        ${attrs({ checked: zone.grow_for_showcase })}
      />
      <label class="lanstage-field__label" for="${f}">${t("hero.grow")}</label>
      <p class="lanstage-field__hint">${t("hero.grow_hint")}</p>
    </div>
  </section>`;
}
