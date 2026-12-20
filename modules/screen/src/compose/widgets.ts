/**
 * The widgets' view-models (contracts/screen.md, Widgets): the only data a template can read.
 * Types whose source is not on main yet answer `empty` (plan S13) and are filled by their slice.
 */
import { milestoneBox } from "./milestone-full.js";
import qrcode from "qrcode-generator";
import { graphFields, todayFields } from "./features.js";
import { headerChips } from "./chips.js";
import { foodView } from "./food-view.js";
import { timelineFields } from "./timeline.js";
import type { FoodOrder } from "./food.js";
import type { FeatureFacts } from "./features.js";
import type { Props } from "./layouts.js";
import type { PlaylistView } from "./playing.js";
import { wallKey, wallSettings } from "./photos.js";
import { tourneyFields } from "./tourney.js";
import { hotGameFields, namesOf } from "./hot-game.js";
import type { LiveSurge } from "./hot-game.js";
import type { Holds } from "./arc.js";
import type { TourneyFeed } from "./tourney.js";

export type View = Record<string, unknown> & { qr: Qr | null; stale: boolean; empty: boolean };
export interface Qr {
  url: string;
  label: string;
  image_url: string;
}

/**
 * What the server read from the other modules for one zone; `null` where a read failed. The graphs'
 * facts (the counts, the bot's hours, the phase) are the features' (features.ts, FeatureFacts).
 */
export interface ZoneFacts extends FeatureFacts {
  /** `https://<primary hostname>`, or the request's own origin in IP mode. */
  origin: string;
  eventName: string;
  logoUrl: string | null;
  agenda: AgendaNow | null;
  venue: VenueInfo | null;
  ticker: { text: string | null; until: string | null; source: string | null };
  /**
   * Read only for a zone that shows the widget, so another zone's version never moves with them
   * (src/compose/state.ts). Absent: not read; `null`: nothing to show, or (`checkin`) the read failed.
   */
  playlist?: PlaylistView | null;
  /** The zone's own playlist once through, also while a break's view has none (playing.ts). */
  playlistRun?: number | null;
  /** Each distinct wall the zone's `photo` entries ask for, by wallKey; null: no photos to show. */
  photos?: Record<string, Record<string, unknown> | null>;
  checkin?: CheckinCode | null;
  /** The `stats` view-model's fields (src/compose/stats.ts); null: nothing counted yet. */
  stats?: Record<string, unknown> | null;
  /** The `voice_rooms` and `now_playing` view-models' fields (bot-live.ts); null: none to show. */
  voice?: Record<string, unknown> | null;
  playing?: Record<string, unknown> | null;
  /** The games module's surges on now (hot-game.ts); null: not read. */
  surges?: LiveSurge[] | null;
  /** The `top_games` view-model's fields (top-games.ts); null: nothing played in the window. */
  topGames?: Record<string, unknown> | null;
  /** The photo in its pop slot (photos.ts, photoPop) and the milestone card (milestones.ts). */
  photoPop?: Record<string, unknown> | null;
  milestone?: Record<string, unknown> | null;
  /** The theme's embeds (contracts/theming.md, Embeds). */
  embeds?: { name: string; frame_url: string }[];
  /** Tonight's highlight (features.ts, highlightOf); null: none ahead. */
  highlight?: AgendaItem | null;
  /** The pizza orders not over (food.ts), and whether the box names their holders (L8). */
  food?: { orders: FoodOrder[]; names: boolean };
  /** The day's agenda items, for the coming hours (`agenda_timeline`); absent: none read. */
  timeline?: AgendaItem[];
  /** The coming hours' window start (ms): in the version, so a window that moves rebuilds the zone. */
  timelineFrom?: number;
  /** The zone's key: the coming hours show its items and those of no zone. */
  zoneKey?: string;
  /** The tournament's screens' read (tourney.ts); null: off, or no answer. */
  tourney?: TourneyFeed | null;
  /** The event's big moments' holds and the takeover arc (arc.ts); absent: the defaults. */
  holds?: Holds;
}

/** Notify's rotating code (contracts/notify.md, Check-in by the rotating QR). */
export interface CheckinCode {
  purpose: string;
  code: string;
  url: string;
  valid_until: string;
  rotates_at: string;
}

export interface AgendaItem {
  id: string;
  title: string;
  kind: string;
  starts_at: string;
  ends_at: string | null;
  delay_minutes: number;
  location: string | null;
  visibility: string;
  /** Only in the module read of all items (`GET /internal/agenda/items`). */
  status?: string;
  zone?: string | null;
  /** The planned end, before any delay (contracts/agenda.md); a moved end differs from it. */
  planned_ends_at?: string | null;
  /** Optional in the agenda contract; absent from a read that leaves it out. */
  description?: string | null;
}
export interface AgendaNow {
  current: AgendaItem[];
  next: AgendaItem[];
  /** The items after next (`agenda_now`'s `later`, laterOf); absent: none. */
  later?: AgendaItem[];
}

export interface VenueInfo {
  wifi: { ssid: string; password: string | null; note: string | null; visibility: string }[];
  floor_plan: unknown;
}

// The natural target of each type that has one (contracts/screen.md, Widgets): the hub's pages.
const NATURAL_QR: Record<string, { path: string; label: string }> = {
  agenda_now: { path: "/notify/", label: "Schedule" },
  venue_info: { path: "/notify/", label: "Venue info" },
  now_playing: { path: "/notify/", label: "Now playing" },
};

export function qrImage(url: string): string {
  const code = qrcode(0, "M");
  code.addData(url);
  code.make();
  const svg = code.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

function qrFor(type: string, props: Props, facts: ZoneFacts): Qr | null {
  const setting = props.qr ?? "none";
  let target: { path: string; label: string } | undefined;
  if (setting === "auto") target = NATURAL_QR[type];
  else if (typeof setting === "string" && setting.startsWith("/") && !setting.startsWith("//")) {
    target = { path: setting, label: typeof props.qr_label === "string" ? props.qr_label : "" };
  }
  if (target === undefined) return null;
  const url = facts.origin + target.path;
  return { url, label: target.label, image_url: qrImage(url) };
}

function clockText(at: Date, timeZone: string, part: "time" | "date"): string {
  const options: Intl.DateTimeFormatOptions =
    part === "time"
      ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }
      : { weekday: "short", day: "numeric", month: "short", timeZone };
  return new Intl.DateTimeFormat("en-GB", options).format(at);
}

export const textOf = (iso: string | null, facts: ZoneFacts): string | null =>
  iso === null ? null : clockText(new Date(iso), facts.timeZone, "time");

/** The agenda's screen read already leaves non-public items out; the filter keeps a screen public if one slips in. */
const publicOnly = (items: AgendaItem[]): AgendaItem[] =>
  items.filter((i) => i.visibility === "public");

const rows = (items: AgendaItem[], state: "now" | "next", facts: ZoneFacts) =>
  publicOnly(items).map((i) => ({
    id: i.id,
    name: i.title,
    state: i.delay_minutes > 0 ? "delayed" : state,
    starts_text: textOf(i.starts_at, facts),
    ends_text: textOf(i.ends_at, facts),
    starts_at: i.starts_at,
    ends_at: i.ends_at,
    delay_minutes: i.delay_minutes,
    location: i.location,
    kind: i.kind,
  }));

function agendaRows(facts: ZoneFacts): Record<string, unknown>[] {
  return facts.agenda === null
    ? []
    : [...rows(facts.agenda.current, "now", facts), ...rows(facts.agenda.next, "next", facts)];
}

/**
 * The `countdown` view-model of `given` (tonight's highlight), else of `props.item_id`, else of
 * the zone's next public item.
 */
export function countdownFields(
  facts: ZoneFacts,
  itemId?: string,
  given?: AgendaItem,
): Record<string, unknown> | null {
  if (facts.agenda === null) return null;
  const all = publicOnly([...facts.agenda.current, ...facts.agenda.next]);
  const item =
    given ??
    (itemId === undefined
      ? publicOnly(facts.agenda.next)[0]
      : all.find((i) => i.id === itemId && Date.parse(i.starts_at) > facts.now.getTime()));
  if (item === undefined) return null;
  // The Pulse hero's fields (contracts/screen.md, The Pulse hero). `game` stays null until Screen
  // reads tournament sessions and the games catalogue; `teams_left` until the tournament gives it.
  const first = publicOnly(facts.agenda.next)[0];
  const chip =
    first !== undefined &&
    first.id !== item.id &&
    Date.parse(first.starts_at) < Date.parse(item.starts_at)
      ? { label: first.title, target_at: first.starts_at }
      : null;
  return {
    label: item.title,
    target_at: item.starts_at,
    ends_text: textOf(item.ends_at, facts),
    kind: item.kind,
    description: item.description ?? null,
    game: null,
    chip,
  };
}

/** "Next starts in": the zone's next public item, as a chip inside another box (#919). */
function nextChipFields(facts: ZoneFacts): Record<string, unknown> | null {
  const next = facts.agenda === null ? undefined : publicOnly(facts.agenda.next)[0];
  if (next === undefined) return null;
  const { title, starts_at, location } = next;
  return { label: title, target_at: starts_at, starts_text: textOf(starts_at, facts), location };
}

/** The code's URL is the path alone while the event has no primary hostname: made whole here. */
function checkinFields(code: CheckinCode, facts: ZoneFacts): Record<string, unknown> {
  const url = code.url.startsWith("/") ? facts.origin + code.url : code.url;
  return {
    url,
    label: "Check in",
    image_url: qrImage(url),
    purpose: code.purpose,
    rotates_at: code.rotates_at,
    valid_until: code.valid_until,
  };
}

/** The coming hours' line (`agenda_timeline`), also the run of show's Hours page. */
const lineOf = (facts: ZoneFacts, unitsWide: number): Record<string, unknown> | null =>
  timelineFields(facts.timeline ?? [], {
    nowMs: facts.now.getTime(),
    timeZone: facts.timeZone,
    zoneKey: facts.zoneKey,
    unitsWide,
    orders: facts.food?.orders ?? [],
    time: (iso) => textOf(iso, facts),
  });

/** A type's fields, or null when it has nothing to show; `unitsWide` is its box's width. */
function fields(
  type: string,
  props: Props,
  facts: ZoneFacts,
  embed: string | null,
  unitsWide: number,
): Record<string, unknown> | null {
  switch (type) {
    case "clock":
      return {
        iso: facts.now.toISOString(),
        time: clockText(facts.now, facts.timeZone, "time"),
        date: clockText(facts.now, facts.timeZone, "date"),
        // The header's schedule chips (#1088): every one due, nearest first.
        chips: headerChips({
          orders: facts.food?.orders ?? [],
          items: facts.timeline ?? [],
          nowMs: facts.now.getTime(),
          zoneKey: facts.zoneKey ?? "",
          time: (iso) => textOf(iso, facts),
        }),
      };
    case "agenda_timeline":
      return lineOf(facts, unitsWide);
    case "agenda_now": {
      const items = agendaRows(facts);
      const later = rows(facts.agenda?.later ?? [], "next", facts);
      if (items.length === 0) return null;
      // The run of show (#1088, frames 10a and 10b): with a line to draw, the coming hours are its
      // second page, and the box says what it is above both. The player turns the pages.
      const line = lineOf(facts, unitsWide);
      if (line !== null) {
        const hours = { ...line, page: "Hours", pages: [{ state: "off" }, { state: "on" }] };
        const pages = [{ state: "on" }, { state: "off" }];
        return { title: "Run of show", heading: "Run of show", items, later, page: "Next", pages, hours }; // prettier-ignore
      }
      // The box's own title while nothing runs now (#918): "Coming next", and its rows drop their
      // NEXT label (dashboard.css). A now row labels the rows itself, so there is none then.
      const heading = items.some((i) => i.state === "now") ? {} : { heading: "Coming next" };
      return { title: "Now and next", ...heading, items, later };
    }
    case "countdown": {
      if (props.highlight !== true)
        return countdownFields(
          facts,
          typeof props.item_id === "string" ? props.item_id : undefined,
        );
      const highlight =
        facts.highlight == null ? null : countdownFields(facts, undefined, facts.highlight);
      return highlight === null ? null : { ...highlight, highlight: true };
    }
    case "today_numbers":
      return todayFields(facts, unitsWide);
    case "activity_graph":
      return graphFields(props, facts, unitsWide);
    case "venue_info": {
      if (facts.venue === null) return null;
      const wifi = facts.venue.wifi
        .filter((n) => n.visibility === "public")
        .map((n) => ({ ssid: n.ssid, password: n.password, note: n.note }));
      const hasFloorPlan = facts.venue.floor_plan !== null;
      return wifi.length === 0 && !hasFloorPlan ? null : { wifi, has_floor_plan: hasFloorPlan };
    }
    case "qr": {
      const path = props.url;
      if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return null;
      const url = facts.origin + path;
      return {
        url,
        label: typeof props.label === "string" ? props.label : "",
        image_url: qrImage(url),
      };
    }
    case "logo":
      return facts.logoUrl === null ? null : { url: facts.logoUrl, name: facts.eventName };
    case "ticker":
      return facts.ticker.text === null ? null : { ...facts.ticker };
    case "playlist":
      return facts.playlist == null ? null : { ...facts.playlist };
    case "photo":
      return facts.photos?.[wallKey(wallSettings(props))] ?? null;
    case "stats": {
      // A zero is no content (#923 sheet 02): with nobody online, in voice or checked in, Right
      // now is empty and skipped like any widget with nothing to show, never a big "0".
      const s = facts.stats ?? null;
      const counted = ["online", "in_voice", "checked_in"].some(
        (k) => typeof s?.[k] === "number" && s[k] > 0,
      );
      return counted ? s : null;
    }
    case "voice_rooms":
      return facts.voice ?? null;
    case "now_playing":
      return facts.playing ?? null;
    case "top_games":
      return facts.topGames ?? null;
    case "hot_game": {
      const holdMs = facts.holds?.hotMs ?? 60_000;
      const time = (iso: string) => textOf(iso, facts);
      const nowMs = facts.now.getTime();
      const hot = hotGameFields(facts.surges ?? [], { origin: facts.origin, holdMs, time, qr: qrImage, nowMs }); // prettier-ignore
      return hot === null || props.show_names !== true ? hot : { ...hot, ...namesOf(hot, facts.playing) }; // prettier-ignore
    }
    case "photo_pop":
      return facts.photoPop ?? null;
    case "milestone":
      // "reached 23:07 · since the doors" and the bar over the rest of its 5 min (#1184, r5-04).
      return milestoneBox(facts);
    case "next_chip":
      return nextChipFields(facts);
    case "food_status":
      return facts.food === undefined ? null : foodView(facts.food.orders, facts, facts.food.names);
    case "checkin_qr":
      return facts.checkin == null ? null : checkinFields(facts.checkin, facts);
    case "embed": {
      const found = facts.embeds?.find((e) => e.name === embed);
      return found === undefined ? null : { frame_url: found.frame_url, logo_url: facts.logoUrl };
    }
    default:
      // The tournament's feeds (tourney.ts); later steps' feeds and claim-only templates: none.
      return tourneyFields(type, facts) ?? null;
  }
}

/** Sources whose read failed: their widgets are empty and marked stale, never an error. */
function isStale(type: string, facts: ZoneFacts): boolean {
  if (type === "agenda_now" || type === "countdown" || type === "next_chip")
    return facts.agenda === null;
  if (type === "venue_info") return facts.venue === null;
  if (type === "checkin_qr") return facts.checkin === null;
  return false;
}

/** A whole 16:9 screen's width in units of its short side (layouts.ts, unitsWide). */
const SCREEN_UNITS_WIDE = 1600 / 9;

/** A widget's view in a box `unitsWide` wide (layouts.ts, unitsWide); a whole screen if unsaid. */
export function viewOf(
  type: string,
  props: Props,
  facts: ZoneFacts,
  embed: string | null = null,
  unitsWide = SCREEN_UNITS_WIDE,
): View {
  const found = fields(type, props, facts, embed, unitsWide);
  return {
    ...(found ?? {}),
    qr: found === null ? null : qrFor(type, props, facts),
    stale: isStale(type, facts),
    empty: found === null,
  };
}
