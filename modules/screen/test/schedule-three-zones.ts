/**
 * The Schedule page of an event of three zones and four days (#1706's acceptance test), drawn
 * through the page's own steps on the scheduler's calendar: the drawings' welcome loops and
 * evening sponsors that wait for them, a menu, and the partners' breaks. Times are in UTC; now is
 * 14:51 on the first day, as drawn.
 */
import { html } from "@lanstage/ui";
import type { Calendar } from "../src/content/calendar.js";
import type { BreakPlaylist } from "../src/playback/break-play.js";
import { zoneCalendar } from "../src/schedule/calendar.js";
import type { WeeklyWindow } from "../src/schedule/winner.js";
import { translator } from "../src/studio/messages.js";
import { clipCalendar, columnSpan, dayChoices, localDate, openingDay, pageReadRange, scheduleAxis } from "../src/studio/schedule-axis.js"; // prettier-ignore
import { scheduleModel } from "../src/studio/schedule-model.js";
import { oneDayShown } from "../src/studio/schedule-pieces.js";
import { ALL_ZONES, scheduleView } from "../src/studio/schedule-view.js";
import type { ViewContext } from "../src/studio/views.js";

export const TZ = "UTC";
export const DAYS = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];
export const ZONES = [
  { key: "entrance", name: "Entrance" },
  { key: "main", name: "Main hall" },
  { key: "cafe", name: "Café" },
];
export const NOW = Date.parse("2026-12-28T14:51:00Z");
const EVERY = [1, 2, 3, 4, 5, 6, 7];
const PLAYLISTS = new Map([
  ["loop", "Welcome loop"],
  ["evening", "Evening sponsors"],
  ["menu", "Menu"],
  ["partners", "Partners loop"],
]);

export const weekly = (id: string, zoneKey: string, playlistId: string, priority: number, start: number, end: number): WeeklyWindow => ({ id, zoneKey, playlistId, priority, layoutId: null, days: EVERY, startMinute: start, endMinute: end, agendaItemId: null }); // prettier-ignore
export const WINDOWS = [
  weekly("w1", "entrance", "loop", 10, 420, 1440),
  weekly("w2", "main", "loop", 10, 480, 1380),
  weekly("w3", "main", "evening", 5, 1080, 120),
  weekly("w4", "main", "menu", 50, 1095, 1155),
  weekly("w5", "cafe", "menu", 10, 600, 1200),
];
const PARTNERS: BreakPlaylist = {
  id: "partners",
  type: "break",
  name: "Partners loop",
  priority: 0,
  slideshowImageSeconds: null,
  items: [],
  break: {
    zones: [],
    periodSeconds: 3600,
    breakSeconds: 45,
    windowStartMinute: 720,
    windowEndMinute: 1320,
    playOnce: false,
    region: "playlist",
    mode: "timeline",
    slideshowDwellSeconds: null,
    shuffle: false,
  },
};

function calendarOf(from: number, to: number, windows = WINDOWS): Calendar {
  const zones = ZONES.map((z) =>
    zoneCalendar(
      {
        zoneKey: z.key,
        windows,
        timeZone: TZ,
        playlistPriorities: new Map(),
        breakPlaylists: [PARTNERS],
        crewItems: new Set(),
        revealCrew: true,
      },
      new Date(from),
      new Date(to),
    ),
  );
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), time_zone: TZ, zones }; // prettier-ignore
}

export const ctx = (rights: string[] = ["screen.content.read"], nowMs = NOW): ViewContext => ({
  t: translator("en"),
  rights: new Set(rights),
  nowMs,
  timeZone: TZ,
  startUrl: null,
});

const shownZonesOf = (zone: string) =>
  zone === ALL_ZONES ? ZONES : ZONES.filter((z) => z.key === zone);

/** The day the page opens `zone` on at `nowMs`, asked without a day, as schedule-page.ts picks it. */
export function openedDay(zone: string, nowMs: number, days = DAYS): string {
  const shownZones = shownZonesOf(zone);
  const oneDay = oneDayShown(shownZones.length, days.length);
  const today = localDate(nowMs, TZ);
  const choices = dayChoices(days, undefined, today);
  const range = pageReadRange(oneDay ? choices : days, TZ);
  const read = calendarOf(range.from, range.to);
  const shown = read.zones.filter((z) => shownZones.some((s) => s.key === z.zone_key));
  return openingDay(choices, today, (d) => scheduleAxis(shown, oneDay ? [d] : days, TZ), nowMs, TZ); // prettier-ignore
}

/** The page's body and style for `zone` (a key or `all`) on `day`, as schedule-page.ts builds it. */
export function schedulePage(
  zone: string,
  day: string,
  days = DAYS,
  editable = false,
  nowMs = NOW,
  windows = WINDOWS,
) {
  const shownZones = shownZonesOf(zone);
  const oneDay = oneDayShown(shownZones.length, days.length);
  const shownDays = oneDay ? [day] : days;
  const range = pageReadRange(shownDays, TZ);
  const read = calendarOf(range.from, range.to, windows);
  const shown = { ...read, zones: read.zones.filter((z) => shownZones.some((s) => s.key === z.zone_key)) }; // prettier-ignore
  const axis = scheduleAxis(shown.zones, shownDays, TZ);
  const calendar = clipCalendar(shown, {
    starts_at: columnSpan(shownDays[0] as string, axis, TZ).starts_at,
    ends_at: columnSpan(shownDays.at(-1) as string, axis, TZ).ends_at,
  });
  const model = scheduleModel({
    calendar,
    days: shownDays,
    axis,
    zoneNames: new Map(ZONES.map((z) => [z.key, z.name])),
    playlistNames: PLAYLISTS,
    labels: new Map(),
    nowMs,
  });
  const span = columnSpan(day, axis, TZ);
  const c = ctx(editable ? ["screen.content.read", "screen.content.write"] : undefined, nowMs);
  return scheduleView(c, {
    model,
    calendar,
    zones: ZONES as never,
    zone,
    days,
    day,
    oneDay,
    look: { starts_at: span.starts_at, ends_at: span.ends_at },
    now: days.includes(localDate(nowMs, TZ)) ? calendarOf(nowMs, nowMs + 2 * 86_400_000, windows) : null, // prettier-ignore
    playlists: new Map(
      [...PLAYLISTS].map(([id, name]) => [id, { name, break: id === "partners" ? { window_start_minute: 720, window_end_minute: 1320 } : null }]), // prettier-ignore
    ) as never,
    at: html`<details class="lanstage-card lanstage-sched__ask" id="lanstage-sched-at"><summary><h2 class="lanstage-card__title">What plays at…</h2></summary></details>`, // prettier-ignore
    editor: editable
      ? { add: html`<button class="lanstage-button lanstage-button--primary" type="button" data-window-new>Add window</button>`, dialog: html`` } // prettier-ignore
      : null,
  });
}
