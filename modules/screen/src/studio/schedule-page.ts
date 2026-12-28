/**
 * The schedule page's read (plan #190, S2; #1706): the event's days, the calendar answer through
 * the same read as `GET /api/screen/schedules/calendar`, and the names it shows. The page opens on
 * the first zone that has screens, and `zone=all` shows every zone; a zone the event has not (an
 * old link) opens the default zone, not an error. Where the days do not fit side by side, one day
 * shows (`day`; else the day whose column holds now, past midnight the evening before, else today
 * during the event, else the first); otherwise every day is read. Now reads
 * every zone from now on. Writers also get the window editor (#267); every reader gets "what
 * plays at…".
 */
import type { EventInfo, Html } from "@lanstage/ui";
import { loadAgendaChoices, loadAgendaLabels } from "../content/agenda.js";
import type { AgendaChoice } from "../content/agenda.js";
import { readCalendar } from "../content/calendar.js";
import { loadPlaylists } from "../content/playlists.js";
import { listSchedules } from "../content/schedules.js";
import type { ScheduleDeps } from "../content/schedules.js";
import type { Sources } from "../compose/sources.js";
import { shownZone } from "./help.js";
import type { SeenDevice } from "./help.js";
import {
  clipCalendar,
  columnSpan,
  dayChoices,
  localDate,
  openingDay,
  pageReadRange,
  scheduleAxis,
} from "./schedule-axis.js";
import { LIVING } from "../compose/layouts-living.js";
import { layoutsOf } from "./event-layouts.js";
import { readWhatPlays } from "./schedule-at.js";
import type { WindowFacts } from "./schedule-at.js";
import { whatPlaysCard } from "./schedule-at-view.js";
import { WRITE, editorView } from "./schedule-editor.js";
import { eventDays, scheduleModel } from "./schedule-model.js";
import { oneDayShown } from "./schedule-pieces.js";
import { ALL_ZONES, scheduleView } from "./schedule-view.js";
import type { ViewContext, ZoneSummary } from "./views.js";

export interface ScheduleQuery {
  zone?: string | undefined;
  /** The day picked (`YYYY-MM-DD`). */
  day?: string | undefined;
  /** "What plays at…": a day (`YYYY-MM-DD`) and a 24 h `HH:MM` in the event's time zone, and its zone. */
  at_day?: string | undefined;
  at?: string | undefined;
  at_zone?: string | undefined;
}

export interface SchedulePageDeps extends Pick<ScheduleDeps, "db" | "settings"> {
  sources: Sources;
}

const NOW_READ_MS = 2 * 86_400_000;

/** The ISO weekday of a `YYYY-MM-DD` date. */
const isoDayOf = (date: string): number => new Date(`${date}T12:00:00Z`).getUTCDay() || 7;

export async function schedulePage(
  deps: SchedulePageDeps,
  tenantId: string,
  c: ViewContext,
  event: EventInfo,
  zones: readonly ZoneSummary[],
  devices: readonly SeenDevice[],
  query: ScheduleQuery,
): Promise<{ body: Html; style: string }> {
  const tz = c.timeZone;
  const days = eventDays(event.startsAt ?? undefined, event.endsAt ?? undefined, tz, c.nowMs);
  // Only which zones have screens, to open on the first: the page shows no device.
  const screened = new Set(devices.flatMap((d) => shownZone(d, devices) ?? []));
  const fallback = (zones.find((z) => screened.has(z.key)) ?? zones[0])?.key;
  const zone =
    query.zone === ALL_ZONES
      ? undefined
      : zones.some((z) => z.key === query.zone)
        ? query.zone
        : fallback;
  const today = localDate(c.nowMs, tz);
  const oneDay = oneDayShown(zone === undefined ? zones.length : 1, days.length);
  // The day is chosen once the calendar is read: its axis says whether the evening before holds now.
  const choices = dayChoices(days, query.day, today);
  const writer = c.rights.has(WRITE);
  const range = pageReadRange(oneDay ? choices : days, tz);
  const during = days.includes(today);
  const revealCrew = c.rights.has("agenda.crew.read");
  const [read, now, playlists, labels, windows, items] = await deps.db.tenant(async (t) => {
    const facts = (await listSchedules(t)) as unknown as WindowFacts[];
    const bound = new Set(facts.flatMap((w) => w.agenda_item_id ?? []));
    const calendar = (from: number, to: number) =>
      readCalendar(t, { from: new Date(from), to: new Date(to), zone: undefined, timeZone: tz, revealCrew }); // prettier-ignore
    return [
      await calendar(range.from, range.to),
      // Two days on, so a window that plays now has its end, and what follows it, in the read.
      during ? await calendar(c.nowMs, c.nowMs + NOW_READ_MS) : null,
      await loadPlaylists(t),
      await loadAgendaLabels(t),
      facts,
      writer ? await loadAgendaChoices(t, bound) : ([] as AgendaChoice[]),
    ] as const;
  });
  const layouts = await layoutsOf(deps.sources, tenantId);
  const shown = { ...read, zones: read.zones.filter((z) => zone === undefined || z.zone_key === zone) }; // prettier-ignore
  const day = openingDay(choices, today, (d) => scheduleAxis(shown.zones, oneDay ? [d] : days, tz), c.nowMs, tz); // prettier-ignore
  const shownDays = oneDay ? [day] : days;
  const axis = scheduleAxis(shown.zones, shownDays, tz);
  const look = { starts_at: columnSpan(day, axis, tz).starts_at, ends_at: columnSpan(day, axis, tz).ends_at }; // prettier-ignore
  const calendar = clipCalendar(shown, {
    starts_at: columnSpan(shownDays[0] as string, axis, tz).starts_at,
    ends_at: columnSpan(shownDays.at(-1) as string, axis, tz).ends_at,
  });
  const model = scheduleModel({
    calendar,
    days: shownDays,
    axis,
    zoneNames: new Map(zones.map((z) => [z.key, z.name])),
    playlistNames: new Map(playlists.map((p) => [p.id, p.name])),
    labels,
    nowMs: c.nowMs,
  });
  const atZone = zones.some((z) => z.key === query.at_zone) ? query.at_zone : (zone ?? fallback);
  const at = await readWhatPlays(deps, c, { tenantId, layouts }, atZone, {
    // Asked without a day (an old link, or the page's first ask), the event's day today or its first.
    day: query.at_day ?? (days.includes(today) ? today : days[0]),
    time: query.at,
  });
  const names = new Map(playlists.map((p) => [p.id, p.name]));
  const picked = zone ?? ALL_ZONES;
  return scheduleView(c, {
    model,
    calendar,
    zones,
    zone: picked,
    days,
    day,
    oneDay,
    look,
    now,
    playlists: new Map(playlists.map((p) => [p.id, p])),
    at: whatPlaysCard(c, at, {
      zones,
      windows,
      playlists: names,
      layouts: new Map([[LIVING, c.t("layout.living")], ...layouts.map((l) => [l.id, l.name] as const)]), // prettier-ignore
      labels,
      days,
      page: { zone: picked, day },
      open: query.at !== undefined,
    }),
    editor: writer
      ? editorView(c, {
          zones,
          playlists: playlists.filter((p) => p.type !== "break"),
          layouts,
          items,
          windows,
          zone: zone ?? fallback ?? "",
          isoDay: isoDayOf(day),
        })
      : null,
  });
}
