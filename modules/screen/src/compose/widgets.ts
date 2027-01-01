/**
 * The widgets' view-models (contracts/screen.md, Widgets): the only data a template can read.
 * Types whose source is not on main yet answer `empty` (plan S13) and are filled by their slice.
 */
import { milestoneBox } from "./milestone-full.js";
import qrcode from "qrcode-generator";
import { graphFields, todayFields } from "./features.js";
import { headerChips } from "./chips.js";
import { foodView } from "./food-view.js";
import { finalsFields, finalsTag } from "./finals-view.js";
import { timelineFields } from "./timeline.js";
import type { ZoneFacts } from "./facts.js";
import { sampleFields } from "./sample.js";
import type { Props } from "./layouts.js";
import { HUB_QR_PATH, hubTarget } from "./layout-parts.js";
import { wallKey, wallSettings } from "./photos.js";
import { tourneyFields } from "./tourney.js";
import { sessionFields, struckFor, struckRows } from "./tourney-boxes.js";
import { hotGameFields, namesOf } from "./hot-game.js";
import { freshFields, isLate } from "./fresh.js";
import { day } from "@lanstage/kit/i18n";
import { timeText, words } from "./words.js";
import { statsIn, topGamesIn } from "./bot-words.js";
import type { ScreenKey } from "./words.js";

export type { ZoneFacts } from "./facts.js";

export type View = Record<string, unknown> & { qr: Qr | null; stale: boolean; empty: boolean };
export interface Qr {
  url: string;
  label: string;
  image_url: string;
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
  /** The ids the item names (contracts/agenda.md); a session's item names its session. */
  links?: { tournament_session_id?: string };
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

// The natural target of each type that has one (contracts/screen.md, Widgets): the hub's page
// that says the same (#1582). `/notify/` is the organisers' topic list, and the hub QR's mark.
const NATURAL_QR: Record<string, { path: string; label: ScreenKey }> = {
  agenda_now: { path: "/notify/schedule", label: "qr.schedule" },
  venue_info: { path: "/", label: "qr.venue_info" },
  now_playing: { path: "/games/", label: "qr.now_playing" },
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
  if (setting === "auto") {
    const natural = NATURAL_QR[type];
    if (natural !== undefined) target = { ...natural, label: words(facts.lang)(natural.label) };
  } else if (typeof setting === "string" && setting.startsWith("/") && !setting.startsWith("//")) {
    target = { path: setting, label: typeof props.qr_label === "string" ? props.qr_label : "" };
  }
  if (target === undefined) return null;
  // Off, the games pages say "Games are not at this event" (#1587): a code there leads nowhere.
  if (facts.gamesOff === true && /^\/games(\/|$)/.test(target.path)) return null;
  const url = facts.origin + target.path;
  return { url, label: target.label, image_url: qrImage(url) };
}

// One date formatter per time zone, as words.ts keeps the times' (#1496).
const dates = new Map<string, Intl.DateTimeFormat>();

/** The clock's date: "Fri 11 Dec" in English, the kit's "pe 11.12." in Finnish. */
function dateText(at: Date, timeZone: string, lang: ZoneFacts["lang"]): string {
  if (lang === "fi") return day(at, timeZone, lang);
  let format = dates.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone }); // prettier-ignore
    dates.set(timeZone, format);
  }
  return format.format(at);
}

export const textOf = (iso: string | null, facts: ZoneFacts): string | null =>
  iso === null ? null : timeText(new Date(iso), facts.timeZone, facts.lang);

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
  // The Pulse hero's fields (contracts/screen.md, The Pulse hero): a session's game and teams.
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
    ...sessionFields(facts, item),
    chip,
    // A session cancelled or postponed a moment ago, struck through over it (#1495, E8).
    ...(itemId === undefined ? struckFor(facts, item) : {}),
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
    label: words(facts.lang)("qr.check_in"),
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
    say: words(facts.lang),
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
        time: timeText(facts.now, facts.timeZone, facts.lang),
        date: dateText(facts.now, facts.timeZone, facts.lang),
        // The header's schedule chips (#1088): every one due, nearest first.
        chips: headerChips({
          orders: facts.food?.orders ?? [],
          items: facts.timeline ?? [],
          nowMs: facts.now.getTime(),
          zoneKey: facts.zoneKey ?? "",
          time: (iso) => textOf(iso, facts),
          say: words(facts.lang),
          finals: finalsTag(facts.finals, words(facts.lang)),
          ...(facts.times === undefined ? {} : { leadMs: facts.times.chip_lead_minutes * 60_000 }),
        }),
      };
    case "agenda_timeline":
      return lineOf(facts, unitsWide);
    case "agenda_now": {
      const say = words(facts.lang);
      // The label above a row's name: its state in the event's language, as the template draws it.
      const said = <R extends Record<string, unknown>>(r: R) => ({ ...r, state_text: say(`agenda.state.${String(r.state)}` as ScreenKey) }); // prettier-ignore
      const items = [...struckRows(facts), ...agendaRows(facts)].map(said);
      const later = rows(facts.agenda?.later ?? [], "next", facts).map(said);
      if (items.length === 0) return null;
      // The run of show (#1088, frames 10a and 10b): with a line to draw, the coming hours are its
      // second page, and the box says what it is above both. The player turns the pages.
      const line = lineOf(facts, unitsWide);
      if (line !== null) {
        const hours = {
          ...line,
          page: say("agenda.page.hours"),
          pages: [{ state: "off" }, { state: "on" }],
        };
        const pages = [{ state: "on" }, { state: "off" }];
        const title = say("agenda.run_of_show");
        return { title, heading: title, items, later, page: say("agenda.page.next"), pages, hours }; // prettier-ignore
      }
      // The box's own title while nothing runs now (#918): "Coming next", and its rows drop their
      // NEXT label (dashboard.css). A now row labels the rows itself, so there is none then.
      const heading = items.some((i) => i.state === "now")
        ? {}
        : { heading: say("agenda.coming_next") };
      return { title: say("agenda.now_and_next"), ...heading, items, later };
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
      if (path === HUB_QR_PATH) {
        const hub = hubTarget(facts.origin, facts.zoneKey);
        return { ...hub, label: words(facts.lang)("qr.hub"), image_url: qrImage(hub.url) };
      }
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
      return counted ? statsIn(s, facts.lang) : null;
    }
    case "voice_rooms":
      return facts.voice ?? null;
    case "now_playing":
      return facts.playing ?? null;
    case "top_games":
      return topGamesIn(facts.topGames ?? null, facts.lang);
    case "hot_game": {
      const holdMs = facts.holds?.hotMs ?? 60_000;
      const time = (iso: string) => textOf(iso, facts);
      const nowMs = facts.now.getTime();
      const hot = hotGameFields(facts.surges ?? [], { origin: facts.origin, holdMs, time, qr: qrImage, nowMs, say: words(facts.lang) }); // prettier-ignore
      // Playing now's row outlives a late presence count (content.ts): its names are as old.
      const named = facts.botLate?.presence === undefined ? facts.playing : null;
      return hot === null ? hot : { ...hot, ...namesOf(hot, named) };
    }
    case "photo_pop":
      return facts.photoPop ?? null;
    case "milestone":
      // "reached 23:07 · since the doors" and the bar over the rest of its 5 min (#1184, r5-04).
      return milestoneBox(facts);
    case "next_chip":
      return nextChipFields(facts);
    case "finals":
      return finalsFields(facts.finals, words(facts.lang));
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
      return tourneyFields(type, facts, props) ?? null;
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
  const drawn = freshFields(type, fields(type, props, facts, embed, unitsWide), facts, props);
  // Studio's sample preview (#1498) fills only what would be empty: real numbers stay unmarked.
  // A graph still collecting (a preview's "Collecting…", content.ts) has no numbers yet either.
  const real = facts.sample === true && drawn?.collecting === true ? null : drawn;
  const found = real ?? (facts.sample === true ? sampleFields(type, props, facts, unitsWide) : null); // prettier-ignore
  return {
    ...(found ?? {}),
    qr: found === null ? null : qrFor(type, props, facts),
    stale: isStale(type, facts) || (real !== null && isLate(type, facts, props)),
    empty: found === null,
  };
}
