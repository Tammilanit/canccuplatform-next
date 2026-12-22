/**
 * A zone editor's regions (zone-views.ts): each region's widgets and settings as the zone saves
 * them, and the chosen region's detail card.
 */
import { attrs, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { boxProblem } from "../compose/boxes.js";
import { CHIPS, DEFAULT_DWELL_S, NOT_HERO } from "../compose/build.js";
import { roleOf } from "../compose/layouts.js";
import type { Area, Layout } from "../compose/layouts.js";
import { boxPart } from "./layout-views.js";
import type { BoxInfo } from "./layout-views.js";
import { boxPixels } from "../compose/pool.js";
import { nameOf } from "./messages.js";
import { fitsPart, fittingTypes, modeOf, modesPart, offersPool } from "./pool-views.js";
import type { BoxMode } from "./pool-views.js";
import { graphPart } from "./graph-settings.js";
import { tourneyPart } from "./tourney-settings.js";
import type { TourneyChoice } from "./tourney-settings.js";
import type { ViewContext } from "./views.js";
import {
  labelled,
  photoWallPart,
  rotationPart,
  screenNamePart,
  select,
} from "./widget-settings.js";
import type { Zone } from "./zone-views.js";

type Entry = Record<string, unknown>;

/** What Studio offers to add to a region; `embed` needs a theme embed, so it is kept, not offered. */
export const WIDGETS = [
  "playlist",
  "photo",
  "photo_pop",
  "agenda_timeline",
  "food_status",
  "leaderboard",
  "bracket",
  "tournament_progress",
  "finalist_cards",
  "player_spotlight",
  "stat_highlight",
  "rivalry",
  "climber",
  "session_recap",
  "best_moments",
  "now_playing",
  "stats",
  "milestone",
  "agenda_now",
  "countdown",
  "next_chip",
  "clock",
  "logo",
  "qr",
  "venue_info",
  "checkin_qr",
  "ticker",
  "today_numbers",
] as const;

/** A widget's own seconds, or undefined: the caller falls back to the region's. */
const ownDwell = (entry: Entry): number | undefined => {
  const seconds = (entry.props as Entry | undefined)?.dwell_seconds;
  return typeof seconds === "number" ? seconds : undefined;
};

/**
 * One widget: a drag handle, its name in words, its seconds, a switch that keeps it in its place
 * while it is off (#787 D3), and move and remove buttons.
 */
export function widgetRow(c: ViewContext, entry: Entry, regionDwell: number): Html {
  const { t } = c;
  const name = typeof entry.widget === "string" ? entry.widget : "";
  const own = ownDwell(entry) !== undefined;
  const button = (action: string, iconName: string, label: string) =>
    html`<button
      class="lanstage-button lanstage-button--ghost lanstage-button--sm lanstage-studio-icon lanstage-studio-icon--${action}"
      type="button"
      data-widget-move="${action}"
      aria-label="${label}"
      title="${label}"
    >
      <span class="lanstage-i lanstage-i--${iconName}" aria-hidden="true"></span>
    </button>`;
  const on = entry.enabled !== false;
  return html`<li
    class="lanstage-studio-widget${on ? "" : " lanstage-studio-widget--off"}"
    draggable="true"
    ${attrs({ "data-entry": JSON.stringify(entry), "data-own-dwell": own })}
  >
    <span
      class="lanstage-studio-widget__handle"
      title="${t("zone.handle")}"
      aria-hidden="true"
    ></span
    ><span class="lanstage-studio-widget__name">${nameOf(t, "widget", name)}</span
    ><span class="lanstage-studio-widget__meta lanstage-small lanstage-muted"
      >${
        CHIPS.has(name)
          ? t("zone.widget_chip")
          : t("zone.widget_dwell", { seconds: ownDwell(entry) ?? regionDwell })
      }</span
    ><input
      class="lanstage-switch"
      type="checkbox"
      data-widget-on
      ${attrs({ checked: on, "aria-label": t("zone.widget_on"), title: t("zone.widget_on") })}
    />${button("up", "left", t("zone.up"))}${button("down", "right", t("zone.down"))}${button("remove", "close", t("zone.remove"))}
  </li>`;
}

/** The hero's turn, 30–60 s (#787 D4): chips, not a typed number; the field keeps the choice. */
const HERO_DWELLS = [30, 45, 60];

function heroDwellPart(c: ViewContext, f: string, dwell: number | undefined, layoutDwell: number) {
  const { t } = c;
  const picked = dwell ?? layoutDwell;
  // The layout's own turn and a stored one of another length are chips too: one is always
  // pressed, and the layout's own (which leaves the field empty) can always be picked again.
  const chips = [...new Set([...HERO_DWELLS, layoutDwell, picked])].sort((a, b) => a - b);
  return html`<div class="lanstage-field">
    <label class="lanstage-field__label" for="${f}-dwell">${t("zone.hero_dwell")}</label>
    <input
      type="hidden"
      id="${f}-dwell"
      name="dwell_seconds"
      ${attrs({ value: dwell, placeholder: String(layoutDwell) })}
    />
    <div class="lanstage-chips" role="group" aria-label="${t("zone.hero_dwell")}">
      ${chips.map(
        (s) =>
          html`<button
            class="lanstage-chip"
            type="button"
            ${attrs({ "data-dwell-chip": s, "aria-pressed": String(s === picked) })}
          >
            ${t("zone.dwell_chip", { seconds: s })}
          </button>`,
      )}
    </div>
    <p class="lanstage-field__hint">${t("zone.hero_dwell_hint", { seconds: layoutDwell })}</p>
  </div>`;
}

export interface RegionInfo extends BoxInfo {
  entries: Entry[];
  own: boolean;
  settings: Entry;
  /** The layout's seconds for the region, shown when the zone sets none. */
  layoutDwell: number;
  /** For a box that offers the pool: how it plays (sheet 01); undefined for one that keeps its list. */
  mode?: BoxMode | undefined;
}

/**
 * The box's summary on the map: for a box that offers the pool, its way ("Automatic", "Pinned:
 * Bracket", "Own list: 2"); else the items it plays, so a switched-off one is left out.
 */
const shows = (
  c: ViewContext,
  r: { entries: Entry[]; mode?: BoxMode | undefined; settings: Entry },
): string => {
  const on = r.entries.filter((e) => e.enabled !== false);
  if (r.mode === "auto") return c.t("mode.auto");
  if (r.mode === "pin") {
    const pin = r.settings.pin as { widget?: unknown };
    return c.t("mode.pinned_short", { widget: nameOf(c.t, "widget", String(pin.widget)) });
  }
  if (r.mode === "own") return c.t("mode.own_short", { count: on.length });
  return on.length === 0
    ? c.t("zone.region_empty")
    : on
        .map((e) => nameOf(c.t, "widget", typeof e.widget === "string" ? e.widget : ""))
        .join(" → ");
};

const FRAME = new Set(["header", "ticker", "backdrop"]);

export function regionsOf(
  c: ViewContext,
  zone: Zone,
  layout: Layout,
  boxSeconds = DEFAULT_DWELL_S,
): RegionInfo[] {
  // The layout's regions first, in its order, then any the zone keeps for another layout.
  const ids = [
    ...layout.regions.map((r) => r.id),
    ...Object.keys(zone.regions).filter((id) => !layout.regions.some((r) => r.id === id)),
  ];
  // As the screens draw it: saved areas that stopped fitting give way to the layout's.
  const fit = boxProblem(layout, zone.regions) === null;
  return ids.map((id) => {
    const source = layout.regions.find((r) => r.id === id);
    const settings = (zone.regions[id] ?? {}) as Entry;
    const own = Array.isArray(settings.widgets);
    const entries = own
      ? (settings.widgets as Entry[])
      : ((source?.widgets ?? []) as unknown as Entry[]);
    const area =
      fit && source ? ((settings.area as Area | null | undefined) ?? undefined) : undefined;
    const r = {
      id,
      label: nameOf(c.t, "region", id),
      entries,
      own,
      settings,
      layoutDwell: source?.rotate_seconds ?? boxSeconds,
      area: area ?? source?.area,
      layoutArea: source?.area,
      layer: source?.layer ?? 0,
      hidden: source !== undefined && settings.hidden === true,
      frame: FRAME.has(roleOf(id, settings.role) ?? ""),
      shows: "",
      mode: offersPool(source, roleOf(id, settings.role), settings, layout, area)
        ? modeOf(settings)
        : undefined,
    };
    return { ...r, shows: shows(c, r) };
  });
}

/**
 * The chosen region's detail; the others wait hidden until picked on the map. `screenName` is the
 * zone's setting, drawn only with its (first) header box. A box that offers the pool shows its
 * three ways (sheet 01) and what fits it; its list, turns and timing only while it has its own
 * list. A box that keeps its list (the header, the ticker, the venue rail) shows them always.
 */
export function regionPart(
  c: ViewContext,
  r: RegionInfo,
  layout: Layout,
  shown: boolean,
  screenName: string | null,
  tournaments: readonly TourneyChoice[] = [],
): Html {
  const { t } = c;
  const f = `lanstage-studio-r-${r.id}`;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const dwell = typeof r.settings.dwell_seconds === "number" ? r.settings.dwell_seconds : undefined;
  const regionDwell = dwell ?? r.layoutDwell;
  const hero = roleOf(r.id, r.settings.role) === "hero";
  const source = layout.regions.find((x) => x.id === r.id);
  const pool = r.mode !== undefined && source !== undefined;
  // Without a list of its own a pool box is the Director's (#923 D5), as the hero always is.
  const director = hero || (pool && !r.own);
  const px = r.area === undefined ? null : boxPixels(r.area, layout);
  const list = html`<p class="lanstage-overline">${t("zone.widgets")}</p>
    <ol class="lanstage-studio-widgets" data-widgets>
      ${r.entries.map((e) => widgetRow(c, e, regionDwell))}
    </ol>
    <div class="lanstage-studio-add">
      ${select(
        `${f}-add`,
        "add",
        "",
        WIDGETS.filter((w) => !hero || !NOT_HERO.has(w)).map((w) => [w, nameOf(t, "widget", w)]),
        t("zone.add_widget"),
      )}<button
        class="lanstage-button lanstage-button--secondary lanstage-button--sm"
        type="button"
        data-widget-add
      >
        <span class="lanstage-i lanstage-i--plus" aria-hidden="true"></span>${t("zone.add_widget")}
      </button>
    </div>
    <div class="lanstage-studio-row">
      ${rotationPart(c, f, r.settings, director)}${hero ? heroDwellPart(c, f, dwell, r.layoutDwell) : labelled(`${f}-dwell`, t("zone.dwell"), html`<input class="lanstage-input" type="number" min="5" max="3600" step="1" id="${f}-dwell" name="dwell_seconds" ${attrs({ value: dwell, placeholder: String(r.layoutDwell) })} />`, t("zone.dwell_hint", { seconds: r.layoutDwell }))}${labelled(
        `${f}-idle`,
        t("zone.idle"),
        select(`${f}-idle`, "idle", str(r.settings.idle), [
          ["", t("zone.idle.logo")],
          ["next", t("zone.idle.next")],
          ["blank", t("zone.idle.blank")],
          ["collapse", t("zone.idle.collapse")],
        ]),
      )}
    </div>
    <div class="lanstage-field lanstage-field--check">
      <input
        class="lanstage-check"
        type="checkbox"
        id="${f}-skip"
        name="skip_empty"
        ${attrs({ checked: r.settings.skip_empty !== false })}
      />
      <label class="lanstage-field__label" for="${f}-skip">${t("zone.skip_empty")}</label>
    </div>
    ${photoWallPart(c, r.id, r.entries)}${graphPart(c, r.id, r.entries)}${tourneyPart(c, r.id, r.entries, tournaments)}`;
  // A box that keeps its list follows the layout's widgets until the crew makes them its own.
  const follows = html`<div class="lanstage-field lanstage-field--check">
    <input
      class="lanstage-check"
      type="checkbox"
      id="${f}-layout"
      name="layout_widgets"
      ${attrs({ checked: !r.own })}
    />
    <label class="lanstage-field__label" for="${f}-layout">${t("zone.layout_widgets_list")}</label>
  </div>`;
  return html`<section
    class="lanstage-card lanstage-studio-region"
    ${attrs({ "data-region": r.id, "data-label": r.label, "data-layout-dwell": r.layoutDwell, "data-rotation": hero ? "director" : "sequence", "data-pool-box": pool ? "true" : undefined, hidden: !shown })}
  >
    <p class="lanstage-overline">${t("box.selected")}</p>
    <h2 class="lanstage-card__title lanstage-studio-region__title">
      ${r.label}${px === null ? "" : html`<span class="lanstage-small lanstage-muted">${t("box.pixels", { width: Math.round(px.width), height: Math.round(px.height) })}</span>`}
    </h2>
    ${r.layoutArea === undefined ? "" : boxPart(c, r, layout)}
    ${pool ? html`${modesPart(c, r.id, fittingTypes(r.area ?? source.area, layout), r.settings)}${fitsPart(c, r.area ?? source.area, layout)}` : follows}
    ${screenName === null ? "" : screenNamePart(c, screenName)}
    <div class="lanstage-studio-own" data-own-list ${attrs({ hidden: pool && r.mode !== "own" })}>
      ${list}
    </div>
  </section>`;
}
