/**
 * The Zones and zone editor pages (step 3 plan U6; mockup 08). The editor draws the zone's own
 * settings (`Zone.regions`) over the theme's grid: a map of the layout's regions, each with what
 * it shows in one line, and the chosen region's detail. The page script turns the form back into
 * a `Zone`, lists what changed, previews it in the real player and saves it with the revision read.
 */
import { askAttrs, attrs, emptyState, html, notice } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { DEFAULT_DWELL_S } from "../compose/build.js";
import { roleOf } from "../compose/layouts.js";
import type { Layout } from "../compose/layouts.js";
import { SMOOTHNESS } from "../zone-input.js";
import type { ZoneInput } from "../zone-input.js";
import { TICKER_SPEEDS } from "../ticker/look.js";
import type { SeenDevice } from "./help.js";
import { shownZone } from "./help.js";
import { boxesCard, heroCard, layoutGallery, zoneTabs } from "./layout-views.js";
import { counted } from "./messages.js";
import { regionPart, regionsOf, widgetRow } from "./region-views.js";
import { ownLayoutId } from "../compose/box-settings.js";
import { LIVING } from "../compose/layouts-living.js";
import { holdButtons } from "./shape-words.js";
import { layoutTabs, poolCard, summaryLine } from "./pool-views.js";
import { NO_LIVE } from "./zone-live.js";
import type { EditorLive } from "./zone-live.js";
import { STUDIO, zoneFrame } from "./views.js";
import { labelled, select } from "./widget-settings.js";
import type { ViewContext } from "./views.js";
import {
  previewDialog,
  previewNotice,
  previewOnScreenButton,
  previewSampleField,
  previewTimeField,
} from "./preview-view.js";

export type Zone = Omit<ZoneInput, "revision"> & { revision: number };

const screensOf = (key: string, devices: readonly SeenDevice[]): number =>
  devices.filter((d) => shownZone(d, devices) === key).length;

const ZONES_WRITE = "screen.zones.write";

/**
 * The zones list. `layouts` are the event's (the theme's and the built-ins): each zone's layout is
 * named as its own page names it, its key not at all (#1699).
 */
export function zonesView(
  c: ViewContext,
  zones: readonly Zone[],
  devices: readonly SeenDevice[],
  layouts: readonly Layout[],
): Html {
  const { t } = c;
  const name = (id: string) =>
    id === LIVING ? t("layout.living") : (layouts.find((l) => l.id === id)?.name ?? id);
  const rows = zones.map((z) => {
    const layout = t("zone.summary_layout", { layout: name(ownLayoutId(z.layout_id)) });
    // Only the name is the link; the screens and layout are its muted second line.
    const meta = [counted(t, "zones.screens", screensOf(z.key, devices)), layout];
    return html`<li class="lanstage-list__row">
      <div class="lanstage-list__main">
        <p class="lanstage-list__title">
          <a href="${STUDIO}zones/${encodeURIComponent(z.key)}">${z.name}</a>
        </p>
        <p class="lanstage-list__meta">${meta.join(" · ")}</p>
      </div>
    </li>`;
  });
  const writer = c.rights.has(ZONES_WRITE);
  // Who cannot add a zone (an archived event's crew) is not asked to add one.
  const list =
    zones.length === 0
      ? writer
        ? emptyState({
            icon: "monitor",
            title: t("zones.empty_title"),
            text: t("zones.empty_text"),
          })
        : emptyState({ icon: "monitor", title: t("zones.none_title"), text: t("zones.none_text") })
      : html`<ul class="lanstage-list">
          ${rows}
        </ul>`;
  const add = html`<section class="lanstage-card">
    <h2 class="lanstage-card__title">${t("zones.new")}</h2>
    <form class="lanstage-form" data-new-zone>
      ${labelled("lanstage-studio-zone-name", t("zones.new_name"), html`<input class="lanstage-input" id="lanstage-studio-zone-name" name="name" required maxlength="80" />`)}
      ${labelled("lanstage-studio-zone-key", t("zones.new_key"), html`<input class="lanstage-input" id="lanstage-studio-zone-key" name="key" required pattern="[a-z0-9][a-z0-9_\\-]{1,31}" />`, t("zones.new_key_hint"))}
      <button class="lanstage-button lanstage-button--primary" type="submit">
        ${t("zones.add")}
      </button>
    </form>
  </section>`;
  return html`${list}${writer ? add : ""}`;
}

/** The line under the zone's name in the editor (sheet 01): its screens, layout and switches. */
export const zoneSummary = (
  c: ViewContext,
  zone: Zone,
  layouts: readonly Layout[],
  devices: readonly SeenDevice[],
  live: EditorLive,
): string => summaryLine(c, zone, layouts, screensOf(zone.key, devices), live);

function settingsCard(c: ViewContext, zone: Zone, devices: readonly SeenDevice[]): Html {
  const { t } = c;
  const f = "lanstage-studio-zone";
  const inZone = devices.filter((d) => d.zone_key === zone.key);
  return html`<section class="lanstage-card lanstage-studio-settings">
    ${labelled(`${f}-name`, t("zone.name"), html`<input class="lanstage-input" id="${f}-name" name="name" required maxlength="80" ${attrs({ value: zone.name })} />`)}
    <div class="lanstage-studio-row">
      ${labelled(
        `${f}-header`,
        t("zone.header"),
        select(`${f}-header`, "header", zone.header ?? "", [
          ["", t("zone.header_default")],
          ["separate", t("zone.header.separate")],
          ["shared", t("zone.header.shared")],
        ]),
      )}${labelled(
        `${f}-hub`,
        t("zone.hub_qr"),
        select(`${f}-hub`, "hub_qr", zone.hub_qr, [
          ["always", t("zone.hub_qr.always")],
          ["rotate", t("zone.hub_qr.rotate")],
        ]),
      )}
    </div>
    <div class="lanstage-studio-row">
      ${labelled(
        `${f}-ticker-speed`,
        t("zone.ticker_speed"),
        select(`${f}-ticker-speed`, "ticker_speed", zone.ticker_speed ?? "", [
          ["", t("zone.ticker_speed_event")],
          ...TICKER_SPEEDS.map((s): [string, string] => [s, t(`zone.ticker_speed.${s}`)]),
        ]),
        t("zone.ticker_speed_hint"),
      )}${labelled(
        `${f}-smoothness`,
        t("zone.smoothness"),
        select(
          `${f}-smoothness`,
          "smoothness",
          zone.smoothness,
          SMOOTHNESS.map((s): [string, string] => [s, t(`zone.smoothness.${s}`)]),
        ),
        t("zone.smoothness_hint"),
      )}
    </div>
    <div class="lanstage-studio-row lanstage-studio-row--end">
      <div class="lanstage-field lanstage-field--check">
        <input
          class="lanstage-check"
          type="checkbox"
          id="${f}-sound"
          name="sound_enabled"
          ${attrs({ checked: zone.sound.enabled })}
        />
        <label class="lanstage-field__label" for="${f}-sound">${t("zone.sound_on")}</label>
      </div>
      ${labelled(`${f}-sound-device`, t("zone.sound_device"), select(`${f}-sound-device`, "sound_device", zone.sound.device_id ?? "", [["", t("zone.sound_auto")], ...inZone.map((d): [string, string] => [d.id, d.name])]))}
    </div>
    <div class="lanstage-field lanstage-field--check">
      <input
        class="lanstage-check"
        type="checkbox"
        id="${f}-show-names"
        name="show_names"
        ${attrs({ checked: zone.show_names })}
      />
      <label class="lanstage-field__label" for="${f}-show-names">${t("zone.show_names")}</label>
      <p class="lanstage-field__hint">${t("zone.show_names_hint")}</p>
    </div>
  </section>`;
}

/**
 * The editor for `zone` as saved, drawn with `layoutId` when the crew picked another layout in
 * the gallery: Studio then clears the boxes' sizes and hidden boxes (contracts/screen.md, Box
 * sizes and hidden boxes), and the page saves the pick with the rest. It clears them too for a
 * layout gone missing, whose region ids may name other boxes of the Pulse drawn instead.
 */
export function zoneEditorView(
  c: ViewContext,
  zone: Zone,
  layouts: readonly Layout[],
  devices: readonly SeenDevice[],
  zones: readonly Zone[],
  layoutId: string | null = zone.layout_id,
  edit: string | null = null,
  live: EditorLive = NO_LIVE,
  /** The event's `box_turn_seconds`: a box's turn where nothing names one. */
  boxSeconds = DEFAULT_DWELL_S,
  /** Opened from the Live data list's "Preview with sample data" (#1498): previewed so at once. */
  sample = false,
): Html {
  const { t } = c;
  if (!c.rights.has(ZONES_WRITE)) {
    // Read only (an archived event): what the zone shows, without the editor.
    return html`${zoneTabs(c, zones, zone.key)}
      <section class="lanstage-card">
        <h2 class="lanstage-card__title">${t("zone.preview_title")}</h2>
        <div class="lanstage-studio-thumb lanstage-studio-thumb--preview"><iframe${attrs({ src: zoneFrame(zone.key), title: t("zone.preview_title") })}></iframe></div>
      </section>`;
  }
  // A layout neither the theme nor the built-ins have draws the Pulse, as its screens do; the
  // routes always pass the built-ins, so the Pulse is there.
  // A tab on another layout edits that layout's own boxes (#923 D3), the zone's layout stays.
  const found = layouts.find((l) => l.id === (edit ?? layoutId ?? "pulse"));
  const layout = found ?? layouts.find((l) => l.id === "pulse");
  if (layout === undefined) throw new Error("zoneEditorView needs the built-in layouts");
  const draft: Zone =
    edit !== null
      ? { ...zone, regions: zone.regions_by_layout[edit] ?? {} }
      : layoutId !== zone.layout_id
        ? // A newly picked layout brings its own boxes; the old ones are kept for it (D3).
          {
            ...zone,
            layout_id: layoutId,
            regions: zone.regions_by_layout[layoutId ?? "pulse"] ?? {},
          }
        : found === undefined
          ? {
              ...zone,
              layout_id: layoutId,
              regions: Object.fromEntries(
                Object.entries(zone.regions).flatMap(([id, settings]) => {
                  const rest = Object.entries(settings).filter(
                    ([k]) => k !== "area" && k !== "hidden",
                  );
                  return rest.length === 0 ? [] : [[id, Object.fromEntries(rest)]];
                }),
              ),
            }
          : zone;
  const regions = regionsOf(c, draft, layout, boxSeconds);
  // The hero first, as the mockup opens it: what most of the screen shows.
  const first =
    regions.find((r) => r.id === "hero" && r.area !== undefined && !r.hidden) ??
    regions.find((r) => r.area !== undefined && !r.hidden) ??
    regions[0];
  const header = regions.find((r) => roleOf(r.id, r.settings.role) === "header")?.id;
  const screens = screensOf(zone.key, devices);
  const save = screens === 0 ? t("zone.save_none") : counted(t, "zone.save_on", screens);
  // The preview stays beside the editor; saving is the bar under the pool (sheet 01).
  const side = html`<aside class="lanstage-studio-side">
    <section class="lanstage-card">
      <h2 class="lanstage-card__title">${t("zone.preview_title")}</h2>
      <div class="lanstage-studio-thumb lanstage-studio-thumb--preview"><iframe${attrs({ src: zoneFrame(zone.key), title: t("zone.preview_title"), "data-preview": true })}></iframe></div>
      ${previewTimeField(c)}${previewSampleField(c, sample)}
      <div class="lanstage-studio-preview-row">
        <button class="lanstage-button lanstage-button--secondary" type="button" data-zone-preview>${t("zone.preview")}</button>
        <p class="lanstage-small lanstage-muted">${t("zone.preview_hint")}</p>
      </div>
    </section>
  </aside>`;
  const bar = html`<section class="lanstage-studio-savebar" aria-label="${t("zone.changes")}">
    ${previewOnScreenButton(c)}
    <div class="lanstage-studio-unsaved lanstage-small">
      <span class="lanstage-studio-unsaved__label" data-unsaved hidden
        >${t("change.unsaved", { layout: layout.name })}</span
      >
      <ul class="lanstage-studio-changes" data-changes>
        <li class="lanstage-muted">${t("change.none")}</li>
      </ul>
    </div>
    <div class="lanstage-cluster lanstage-studio-savebar__actions">
      <button
        class="lanstage-button lanstage-button--secondary"
        type="button"
        data-discard
        disabled
      >
        ${t("zone.discard")}</button
      ><button class="lanstage-button lanstage-button--primary" type="submit" data-save disabled>
        ${save}
      </button>
    </div>
    <p class="lanstage-small lanstage-muted lanstage-studio-savebar__hint">
      ${t("zone.undo_hint")}
    </p>
  </section>`;
  const remove = html`<div class="lanstage-studio-remove"><button${attrs({ class: "lanstage-button lanstage-button--danger-ghost", type: "button", "data-call": "DELETE", "data-url": `/api/screen/zones/${encodeURIComponent(zone.key)}`, ...askAttrs({ title: t("zone.delete_ask", { zone: zone.name }), follows: t("zone.delete_follows"), loss: t("zone.delete_loss"), act: t("zone.delete_act", { zone: zone.name }) }), "data-next": `${STUDIO}zones` })}>${t("zone.delete")}</button></div>`;
  const row = html`<template data-widget-row
    >${widgetRow(c, { widget: "" }, boxSeconds)}</template
  >`;
  const names = Object.fromEntries(layouts.map((l) => [l.id, l.name]));
  const form = {
    "data-zone": JSON.stringify(zone),
    "data-layout": layoutId ?? "",
    "data-editing": edit ?? undefined,
    // What the previews compose instead of a missing layout, which their routes refuse.
    "data-layout-drawn": found ? undefined : layout.id,
    // The shape a living zone plays now: a box set by hand holds it there (studio-zone.js).
    "data-shape": layout.id === LIVING ? (live.shape?.layout_id ?? "pulse") : undefined,
    "data-layout-names": JSON.stringify({ "": names.pulse ?? "pulse", ...names }),
    "data-region-names": JSON.stringify(Object.fromEntries(regions.map((r) => [r.id, r.label]))),
  };
  const missing = found
    ? ""
    : notice({
        kind: "warn",
        title: t("zone.layout_missing", { layout: String(layoutId) }),
        text: t("zone.layout_missing_text", { layout: layout.name }),
      });
  return html`${zoneTabs(c, zones, zone.key)}${previewNotice(c)}${missing}
    <form class="lanstage-studio-editor" ${attrs(form)}>
      ${layoutTabs(c, zone, layouts, ownLayoutId(layoutId), layout, live)}
      <div class="lanstage-studio-editor__main">
        <div class="lanstage-studio-work">
          ${boxesCard(c, regions, layout, first?.id)}
          <div class="lanstage-studio-work__box">
            ${regions.map((r) => regionPart(c, r, layout, r === first, r.id === header ? zone.screen_name : null, live.tournaments))}
          </div>
        </div>
        ${layout.id === "dashboard" && edit === null ? heroCard(c, regions, layout, zone) : ""}${poolCard(c, zone, layouts, live)}${bar}
        <section class="lanstage-studio-zone-own">
          <h2 class="lanstage-card__title">${t("zone.settings_title")}</h2>
          <p class="lanstage-small lanstage-muted">${t("zone.settings_desc")}</p>
          ${settingsCard(c, zone, devices)}${edit === null ? layoutGallery(c, layouts, layout.id, draft.regions, zone.layout_id !== LIVING ? holdButtons(c, zone, (id) => names[id] ?? id, []) : []) : ""}${remove}
        </section>
      </div>
      ${side}${row}
    </form>
    ${previewDialog(c, zone.key, devices)}`;
}
