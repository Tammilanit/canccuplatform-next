/**
 * The `Zone` body of `POST` and `PUT /api/screen/zones…`, checked against the contract's `Zone`
 * and `RegionSettings` (contracts/screen.openapi.yaml) and the theme schema's widget entry
 * (contracts/theme.schema.json, `widget`), so the composed state never meets a shape it cannot draw.
 * Unknown fields are refused rather than stored: a typo in Studio would otherwise save silently.
 */
import { LIVING } from "./compose/layouts-living.js";
import { livingRegionsError } from "./zones-living.js";
import { boxProblem } from "./compose/boxes.js";
import { BUILT_IN_LAYOUTS, themeLayouts } from "./compose/layouts.js";
import { MOTION_LEVELS } from "./compose/motion.js";
import { POOL_TYPES } from "./compose/pool.js";
import type { MotionLevel } from "./compose/motion.js";
import type { Sources } from "./compose/sources.js";
import { invalidRequest } from "./http.js";
import { TICKER_SPEEDS } from "./ticker/look.js";
import type { TickerSpeed } from "./ticker/look.js";

export const ZONE_KEY_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

/** A zone key named in a body (`where` is the field), or 400. */
export function zoneKey(value: unknown, where: string): string {
  if (typeof value !== "string" || !ZONE_KEY_RE.test(value)) {
    throw invalidRequest(`\`${where}\` must be a zone key.`);
  }
  return value;
}
/** The theme schema's `name`: layout, region, template and embed ids, props keys. */
export const NAME_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const WIDGET_RE = /^[a-z][a-z0-9_]{0,39}$/;
const ROLES = ["full", "hero", "rail", "venue_rail", "ticker", "header", "backdrop", "overlay"];
const ROTATIONS = ["sequence", "shuffle", "director"];
const INDICATORS = ["line", "ring", "off"];
const IDLES = ["logo", "blank", "collapse", "next"];
const HEADERS = ["separate", "shared"];
const HUB_QRS = ["always", "rotate"];
const SCREEN_NAMES = ["auto", "always", "never"];
export const SMOOTHNESS = ["quick", "smooth", "very_smooth"] as const;
export type Smoothness = (typeof SMOOTHNESS)[number];
const MAX_REGIONS = 32;
export const MAX_LAYOUTS = 16;
const MAX_WIDGETS = 12;
const MAX_PROPS = 32;

export interface ZoneSound {
  enabled: boolean;
  device_id: string | null;
}

export interface ZoneInput {
  key: string;
  name: string;
  layout_id: string | null;
  regions: Record<string, Record<string, unknown>>;
  /** Other layouts' box settings by layout id; the own layout's are `regions` (#923 D1). */
  regions_by_layout: Record<string, Record<string, Record<string, unknown>>>;
  /** The pool's widget types the zone leaves out, on every layout (#923 D12). */
  pool: { exclude: string[] };
  /** Null: the layout's `header`, else `separate` (src/compose/parts.ts). */
  header: "separate" | "shared" | null;
  hub_qr: "always" | "rotate";
  /** `auto`: shown while the event has two or more screens (src/compose/zone-reads.ts, showsName). */
  screen_name: "auto" | "always" | "never";
  /** Null: no trade (src/compose/showcase.ts). */
  hero_region: string | null;
  grow_for_showcase: boolean;
  /** Null: the event's level, moved by the day (src/compose/motion.ts). */
  motion_level: MotionLevel | null;
  /** Null: the event's pace (src/ticker/look.ts). */
  ticker_speed: TickerSpeed | null;
  /** How long and soft every transition is; the player scales them (#922). */
  smoothness: Smoothness;
  /** Whether the screens name who plays (Playing now, the hot game; #1494). */
  show_names: boolean;
  sound: ZoneSound;
  /** Required on PUT; ignored on POST, where it is read-only. */
  revision?: number;
}

type Json = Record<string, unknown>;

export function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function onlyKeys(value: Json, allowed: string[], where: string): void {
  const extra = Object.keys(value).filter((k) => !allowed.includes(k));
  if (extra.length > 0) throw invalidRequest(`${where}: unknown field \`${extra[0]}\`.`);
}

export function oneOf(value: unknown, allowed: string[], where: string): void {
  if (value !== undefined && !allowed.includes(value as string)) {
    throw invalidRequest(`${where} must be one of ${allowed.join(", ")}.`);
  }
}

function widgetEntry(value: unknown, where: string): Json {
  if (!isObject(value)) throw invalidRequest(`${where} must be an object.`);
  onlyKeys(value, ["widget", "enabled", "template", "embed", "props"], where);
  if (value.enabled !== undefined && typeof value.enabled !== "boolean") {
    throw invalidRequest(`${where}.enabled must be true or false.`);
  }
  if (typeof value.widget !== "string" || !WIDGET_RE.test(value.widget)) {
    throw invalidRequest(`${where}.widget must be a widget type such as \`clock\`.`);
  }
  for (const field of ["template", "embed"] as const) {
    const named = value[field];
    if (named !== undefined && (typeof named !== "string" || !NAME_RE.test(named))) {
      throw invalidRequest(`${where}.${field} must be a theme name.`);
    }
  }
  if ((value.widget === "embed") !== (value.embed !== undefined)) {
    throw invalidRequest(`${where}: \`embed\` is required for the embed widget and only there.`);
  }
  if (value.props !== undefined) {
    const props = value.props;
    if (!isObject(props) || Object.keys(props).length > MAX_PROPS) {
      throw invalidRequest(`${where}.props must be an object of at most ${MAX_PROPS} fields.`);
    }
    for (const [k, v] of Object.entries(props)) {
      const scalar =
        (typeof v === "string" && v.length <= 200) ||
        (typeof v === "number" && Number.isFinite(v)) ||
        typeof v === "boolean";
      if (!NAME_RE.test(k) || !scalar) {
        throw invalidRequest(`${where}.props.${k} must be a string, number or boolean.`);
      }
    }
    // The wall would draw such a value as its default (compose/photos.ts), so a zone saved with
    // it would not show what was asked; a theme's or an older zone's still falls back there.
    const seconds = props.photo_seconds;
    if (
      value.widget === "photo" &&
      seconds !== undefined &&
      !(Number.isInteger(seconds) && (seconds as number) >= 5 && (seconds as number) <= 60)
    ) {
      throw invalidRequest(`${where}.props.photo_seconds must be a whole number from 5 to 60.`);
    }
  }
  return value;
}

/** The shape alone; whether it fits the layout is src/compose/boxes.ts's check. */
function areaInput(value: unknown, where: string): void {
  if (!isObject(value)) throw invalidRequest(`${where} must be an object or null.`);
  const fields = ["column", "row", "columns", "rows"];
  onlyKeys(value, fields, where);
  for (const f of fields) {
    const n = value[f];
    if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > 48) {
      throw invalidRequest(`${where}.${f} must be a whole number from 1 to 48.`);
    }
  }
}

function regionSettings(value: unknown, where: string): Json {
  if (!isObject(value)) throw invalidRequest(`${where} must be an object.`);
  onlyKeys(
    value,
    [
      "role",
      "widgets",
      "rotation",
      "indicator",
      "dwell_seconds",
      "skip_empty",
      "idle",
      "area",
      "hidden",
      "pin",
    ],
    where,
  );
  // One widget the box shows while it has something, else the pool (#923 D12).
  if (value.pin !== undefined && value.pin !== null) {
    if (Array.isArray(value.pin)) throw invalidRequest(`${where}.pin must be one widget entry.`);
    widgetEntry(value.pin, `${where}.pin`);
  }
  oneOf(value.role, ROLES, `${where}.role`);
  oneOf(value.rotation, ROTATIONS, `${where}.rotation`);
  oneOf(value.indicator, INDICATORS, `${where}.indicator`);
  oneOf(value.idle, IDLES, `${where}.idle`);
  const dwell = value.dwell_seconds;
  if (
    dwell !== undefined &&
    (!Number.isInteger(dwell) || (dwell as number) < 5 || (dwell as number) > 3600)
  ) {
    throw invalidRequest(`${where}.dwell_seconds must be a whole number from 5 to 3600.`);
  }
  if (value.skip_empty !== undefined && typeof value.skip_empty !== "boolean") {
    throw invalidRequest(`${where}.skip_empty must be true or false.`);
  }
  if (value.hidden !== undefined && typeof value.hidden !== "boolean") {
    throw invalidRequest(`${where}.hidden must be true or false.`);
  }
  if (value.area !== undefined && value.area !== null) areaInput(value.area, `${where}.area`);
  if (value.widgets !== undefined) {
    if (!Array.isArray(value.widgets) || value.widgets.length > MAX_WIDGETS) {
      throw invalidRequest(`${where}.widgets must be a list of at most ${MAX_WIDGETS}.`);
    }
    value.widgets.forEach((w: unknown, i) => widgetEntry(w, `${where}.widgets[${i}]`));
  }
  return value;
}

function regionsOf(value: unknown, where: string): Record<string, Json> {
  if (!isObject(value) || Object.keys(value).length > MAX_REGIONS) {
    throw invalidRequest(`\`${where}\` must be an object of at most ${MAX_REGIONS} regions.`);
  }
  for (const [id, settings] of Object.entries(value)) {
    // A theme's region id starts with a letter; `_full` and `_overlay` are the composed state's own.
    if (!NAME_RE.test(id)) throw invalidRequest(`\`${where}.${id}\` is not a region id.`);
    regionSettings(settings, `${where}.${id}`);
  }
  return value as Record<string, Json>;
}

/** Other layouts' settings; the own layout keeps one place, `regions` (#923 D1). */
function regionsByLayout(value: unknown, own: string): ZoneInput["regions_by_layout"] {
  if (!isObject(value) || Object.keys(value).length > MAX_LAYOUTS) {
    throw invalidRequest(
      `\`regions_by_layout\` must be an object of at most ${MAX_LAYOUTS} layouts.`,
    );
  }
  for (const [id, regions] of Object.entries(value)) {
    if (!NAME_RE.test(id)) throw invalidRequest(`\`regions_by_layout.${id}\` is not a layout id.`);
    if (id === own) {
      throw invalidRequest(
        `\`regions_by_layout.${id}\` is the zone's own layout: its settings go in \`regions\`.`,
      );
    }
    regionsOf(regions, `regions_by_layout.${id}`);
  }
  return value as ZoneInput["regions_by_layout"];
}

function poolInput(value: unknown): ZoneInput["pool"] {
  if (!isObject(value)) throw invalidRequest("`pool` must be an object.");
  onlyKeys(value, ["exclude"], "pool");
  const exclude = value.exclude ?? [];
  if (
    !Array.isArray(exclude) ||
    !exclude.every((t) => typeof t === "string" && POOL_TYPES.includes(t))
  ) {
    throw invalidRequest(`\`pool.exclude\` must list pool widgets: ${POOL_TYPES.join(", ")}.`);
  }
  return { exclude: [...new Set(exclude as string[])] };
}

/** The checked zone, or 400 `invalid_request` naming the first problem. */
export function zoneInput(value: unknown): ZoneInput {
  if (!isObject(value)) throw invalidRequest("The body must be a JSON object.");
  onlyKeys(
    value,
    [
      "key",
      "name",
      "layout_id",
      "regions",
      "regions_by_layout",
      "pool",
      "header",
      "hub_qr",
      "screen_name",
      "hero_region",
      "grow_for_showcase",
      "motion_level",
      "ticker_speed",
      "smoothness",
      "show_names",
      "sound",
      "revision",
    ],
    "zone",
  );
  const { key, name } = value;
  if (typeof key !== "string" || !ZONE_KEY_RE.test(key)) {
    throw invalidRequest(
      "`key` must be 2 to 32 lowercase letters, digits, `-` or `_`, starting with a letter or digit.",
    );
  }
  if (typeof name !== "string" || name.trim().length < 1 || name.length > 80) {
    throw invalidRequest("`name` must be 1 to 80 characters.");
  }
  const regions = regionsOf(value.regions ?? {}, "regions");
  // `null` is the living layout (#1496, U3 A), stored by its id; with a box set by hand it stays
  // `null`, held, as the change-over reads such a zone saved before (zones-living.ts).
  const layout = value.layout_id ?? (livingRegionsError(regions) === null ? LIVING : null);
  if (layout !== null && (typeof layout !== "string" || !NAME_RE.test(layout))) {
    throw invalidRequest("`layout_id` must be a layout id such as `living` or `busy`, or null.");
  }
  const handSet = layout === LIVING ? livingRegionsError(regions) : null;
  if (handSet !== null) throw invalidRequest(handSet);
  const byLayout = regionsByLayout(value.regions_by_layout ?? {}, layout ?? "pulse");
  const pool = poolInput(value.pool ?? {});
  const header = value.header ?? null;
  if (header !== null) oneOf(header, HEADERS, "`header`");
  // Unlike `header`, `hub_qr` has no null: the contract gives it a plain default, `rotate` since
  // #787 D14 (the QR takes turns with the venue rail). A stored `always` stays only while the
  // body says so: a PUT replaces the whole zone, so one without the field takes `rotate`.
  const hubQr = value.hub_qr === undefined ? "rotate" : value.hub_qr;
  oneOf(hubQr, HUB_QRS, "`hub_qr`");
  const screenName = value.screen_name === undefined ? "auto" : value.screen_name;
  oneOf(screenName, SCREEN_NAMES, "`screen_name`");
  // Any region id is kept, also one the layout lacks: the zone survives a layout change.
  const heroRegion = value.hero_region ?? null;
  if (heroRegion !== null && (typeof heroRegion !== "string" || !NAME_RE.test(heroRegion))) {
    throw invalidRequest("`hero_region` must be a region id such as `online`, or null.");
  }
  // Like `hub_qr`, no null: the contract gives it a plain default.
  const grow = value.grow_for_showcase === undefined ? true : value.grow_for_showcase;
  if (typeof grow !== "boolean") throw invalidRequest("`grow_for_showcase` must be true or false.");
  const motionLevel = value.motion_level ?? null;
  if (motionLevel !== null) oneOf(motionLevel, [...MOTION_LEVELS], "`motion_level`");
  const tickerSpeed = value.ticker_speed ?? null;
  if (tickerSpeed !== null) oneOf(tickerSpeed, [...TICKER_SPEEDS], "`ticker_speed`");
  // Like `hub_qr`, no null: the contract gives it a plain default.
  const smoothness = value.smoothness === undefined ? "smooth" : value.smoothness;
  oneOf(smoothness, [...SMOOTHNESS], "`smoothness`");
  // Like `hub_qr`, no null: the contract gives it a plain default.
  const showNames = value.show_names === undefined ? true : value.show_names;
  if (typeof showNames !== "boolean") throw invalidRequest("`show_names` must be true or false.");
  const sound = value.sound ?? {};
  if (!isObject(sound)) throw invalidRequest("`sound` must be an object.");
  onlyKeys(sound, ["enabled", "device_id"], "sound");
  const enabled = sound.enabled ?? true;
  const deviceId = sound.device_id ?? null;
  if (typeof enabled !== "boolean") throw invalidRequest("`sound.enabled` must be true or false.");
  if (deviceId !== null && typeof deviceId !== "string") {
    throw invalidRequest("`sound.device_id` must be a device id or null.");
  }
  const revision = value.revision;
  if (revision !== undefined && (!Number.isInteger(revision) || (revision as number) < 1)) {
    throw invalidRequest("`revision` must be the whole number read with the zone.");
  }
  return {
    key,
    name: name.trim(),
    layout_id: layout,
    regions: regions,
    regions_by_layout: byLayout,
    pool,
    header: header as ZoneInput["header"],
    hub_qr: hubQr as ZoneInput["hub_qr"],
    screen_name: screenName as ZoneInput["screen_name"],
    hero_region: heroRegion,
    grow_for_showcase: grow,
    motion_level: motionLevel as MotionLevel | null,
    ticker_speed: tickerSpeed as TickerSpeed | null,
    smoothness: smoothness as Smoothness,
    show_names: showNames,
    sound: { enabled, device_id: deviceId },
    ...(revision === undefined ? {} : { revision: revision as number }),
  };
}

/**
 * The zone's fields as a preview stores and composes them: all it read but the revision. One
 * helper for both previews (a device's and a zone's), so a new field cannot be missed in one.
 */
export function zoneFields(zone: ZoneInput): Omit<ZoneInput, "revision"> {
  const fields: Partial<ZoneInput> = { ...zone };
  delete fields.revision;
  return fields as Omit<ZoneInput, "revision">;
}

/**
 * 400 when the zone's own areas do not fit its own `layout_id` (`null`: `pulse`) as the theme in
 * effect has it, else the built-in (contracts/screen.md, Box sizes and hidden boxes). Hiding alone
 * cannot make an overlap, so a zone without areas reads no theme. An id neither has is not
 * checked: its screens draw a fallback, where the areas do not apply.
 */
export async function checkBoxes(
  sources: Pick<Sources, "theme">,
  tenantId: string,
  zone: Pick<ZoneInput, "layout_id" | "regions"> & Partial<Pick<ZoneInput, "regions_by_layout">>,
): Promise<void> {
  // Each layout's own settings against that layout (#923 D1).
  const sets: [string, ZoneInput["regions"]][] = [
    [zone.layout_id ?? "pulse", zone.regions],
    ...Object.entries(zone.regions_by_layout ?? {}),
  ];
  const sized = sets.filter(([, regions]) =>
    Object.values(regions).some((s) => s.area !== undefined && s.area !== null),
  );
  if (sized.length === 0) return;
  const theme = await sources.theme(tenantId);
  for (const [id, regions] of sized) {
    const layout =
      themeLayouts(theme?.layouts).find((l) => l.id === id) ??
      BUILT_IN_LAYOUTS.find((l) => l.id === id);
    const problem = layout === undefined ? null : boxProblem(layout, regions);
    if (problem !== null) {
      const where = id === (zone.layout_id ?? "pulse") ? "" : ` (\`regions_by_layout.${id}\`)`;
      throw invalidRequest(problem + where);
    }
  }
}
