/**
 * The living layout in Studio and on the crew's remote (#1496 D7; contracts/screen.md, The living
 * layout): the shape playing now and why in a few plain words, Living as the first layout to pick,
 * and the hold: any layout to hold, or Let go, through `PUT /api/screen/zones/{zone_key}/hold`.
 */
import { attrs, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { LIVING } from "../compose/layouts-living.js";
import { BUILT_IN_LAYOUTS } from "../compose/layouts.js";
import type { Layout } from "../compose/layouts.js";
import type { ViewContext } from "./views.js";

/** `display.shape` of the composed state (compose/shape.ts, shapeDisplay). */
export interface ShapeView {
  layout_id: string;
  living: boolean;
  why: string;
  item: string | null;
  next: { layout_id: string; at: string } | null;
}

export const shapeOf = (display: { shape?: unknown } | undefined): ShapeView | null => {
  const s = display?.shape as Partial<ShapeView> | undefined;
  return typeof s?.layout_id === "string" && typeof s.why === "string" ? (s as ShapeView) : null;
};

/** Whys that name an item when there is one ("Demo Game Cup leads"), and say less without. */
const WITH_ITEM = new Set(["one_leads", "stands_out", "showcase"]);
const WHYS = ["quiet_hours", "late", "little_live", "everyday", "nothing_leads", "one_leads", "stands_out", "showcase", "changing"] as const; // prettier-ignore
/** What holds a zone that is not living: the crew, a schedule window or a scene. */
const HOLDERS = ["held", "window", "scene"] as const;
type Key = Parameters<ViewContext["t"]>[0];
/** A why this Studio does not know yet (a newer server) reads as the change it is. */
const whyOf = (why: string): (typeof WHYS)[number] =>
  (WHYS as readonly string[]).includes(why) ? (why as (typeof WHYS)[number]) : "changing";

const clockIn = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone }).format(
    new Date(iso),
  );

/** "Living: Busy · A lot is live · Demo Game Cup leads", or "Held on Split by the crew". */
export function shapeWords(c: ViewContext, shape: ShapeView, name: (id: string) => string): string {
  const { t } = c;
  if (!shape.living) {
    const by = (HOLDERS as readonly string[]).includes(shape.why) ? shape.why : "held";
    return t(`shape.held_by.${by}` as Key, { layout: name(shape.layout_id) });
  }
  const head = t("shape.living", { shape: name(shape.layout_id) });
  const why =
    shape.next !== null
      ? t("shape.next", { layout: name(shape.next.layout_id), time: clockIn(shape.next.at, c.timeZone) }) // prettier-ignore
      : WITH_ITEM.has(whyOf(shape.why))
        ? shape.item === null
          ? t(`shape.why.${whyOf(shape.why)}_none` as Key)
          : t(`shape.why.${whyOf(shape.why)}` as Key, { item: shape.item })
        : t(`shape.why.${whyOf(shape.why)}` as Key);
  return `${head} · ${why}`;
}

/**
 * The layouts Studio offers with Living first: drawn on the shape playing now (One big before the
 * first compose), whose boxes a living zone's settings apply to by id.
 */
export function withLiving(
  c: ViewContext,
  layouts: readonly Layout[],
  shape: ShapeView | null,
): Layout[] {
  const playing = shape?.living === true ? shape.layout_id : "pulse";
  const base = layouts.find((l) => l.id === playing) ?? layouts.find((l) => l.id === "pulse");
  if (base === undefined) return [...layouts];
  return [{ ...base, id: LIVING, name: c.t("layout.living") }, ...layouts];
}

/** The built-in layouts the remote offers to hold, in Studio's order. */
const HOLDABLE = ["pulse", "busy", "dashboard", "quiet", "hero", "split", "ambient"] as const;

/**
 * The hold as buttons (Studio's held zone, the remote): each layout to hold, and Let go first while
 * held unless `letGo` is false. Each is one call with the revision read; a stale one answers the
 * page's conflict.
 */
export function holdButtons(
  c: ViewContext,
  zone: { key: string; layout_id: string | null; revision: number },
  name: (id: string) => string,
  ids: readonly string[] = HOLDABLE,
  letGo = true,
): Html[] {
  const url = `/api/screen/zones/${encodeURIComponent(zone.key)}/hold`;
  const button = (layoutId: string | null, label: string) =>
    html`<button
      ${attrs({ class: "lanstage-button lanstage-button--secondary lanstage-button--sm", type: "button", "data-call": "PUT", "data-url": url, "data-body": JSON.stringify({ layout_id: layoutId, revision: zone.revision }) })}
    >
      ${label}
    </button>`;
  const held = letGo && zone.layout_id !== LIVING;
  return [
    ...(held ? [button(null, c.t("shape.let_go"))] : []),
    ...ids.filter((id) => id !== zone.layout_id).map((id) => button(id, c.t("shape.hold_on", { layout: name(id) }))), // prettier-ignore
  ];
}

const builtInName =
  (c: ViewContext) =>
  (id: string): string =>
    id === LIVING ? c.t("layout.living") : (BUILT_IN_LAYOUTS.find((l) => l.id === id)?.name ?? id);

/**
 * The crew's remote (mockup 13): under a zone on Live, its shape and why, and with the right to
 * change zones a Hold menu of the built-in layouts, with Let go beside it while held, one press
 * away, not in the menu.
 */
export function remoteHold(
  c: ViewContext,
  zone: { key: string; layout_id: string | null; revision: number },
  shape: ShapeView | null,
): Html | "" {
  const name = builtInName(c);
  const line =
    shape === null
      ? ""
      : html`<p class="lanstage-small" data-shape>${shapeWords(c, shape, name)}</p>`;
  if (!c.rights.has("screen.zones.write")) return line;
  // The menu opens below both buttons (static/studio.js), so neither moves.
  const menu = `lanstage-studio-hold-${zone.key}`;
  return html`${line}
    <div class="lanstage-cluster">
      <button
        ${attrs({ class: "lanstage-button lanstage-button--secondary lanstage-button--sm", type: "button", "aria-expanded": "false", "aria-controls": menu, "data-hold-menu": "" })}
      >
        ${c.t("shape.hold")}</button
      >${holdButtons(c, zone, name, [])}
    </div>
    <div ${attrs({ class: "lanstage-cluster lanstage-studio-hold", id: menu })} hidden>
      ${holdButtons(c, zone, name, HOLDABLE, false)}
    </div>`;
}
