/**
 * The schedule page's read (plan #190, S2): the event's days paged by week, the calendar answer
 * through the same read as `GET /api/screen/schedules/calendar`, and the names it shows. Mockup 09
 * shows one zone at a time: the page opens on the first zone that has screens, and `zone=all`
 * shows every zone. A zone the event has not (an old link) opens the default zone, not an error.
 * Writers also get the window editor (#267); every reader gets "what plays at…".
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
  localDate,
  pageReadRange,
  scheduleAxis,
} from "./schedule-axis.js";
import { LIVING } from "../compose/layouts-living.js";
import { layoutsOf } from "./event-layouts.js";
import { readWhatPlays } from "./schedule-at.js";
import type { WindowFacts } from "./schedule-at.js";
import { whatPlaysCard } from "./schedule-at-view.js";
import { WRITE, editorView } from "./schedule-editor.js";
import { eventDays, pageOfDays, scheduleModel } from "./schedule-model.js";
import { ALL_ZONES, scheduleView } from "./schedule-view.js";
import type { ViewContext, ZoneSummary } from "./views.js";

export interface ScheduleQuery {
  zone?: string | undefined;
  from?: string | undefined;
  /** The day a phone shows. */
  day?: string | undefined;
  /** "What plays at…": a day (`YYYY-MM-DD`) and a 24 h `HH:MM` in the event's time zone, and its zone. */
  at_day?: string | undefined;
  at?: string | undefined;
  at_zone?: string | undefined;
}

export interface SchedulePageDeps extends Pick<ScheduleDeps, "db" | "settings"> {
  sources: Sources;
}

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
  const page = pageOfDays(days, query.from);
  // Only which zones have screens, to open on the first: the page shows no device.
  const screened = new Set(devices.flatMap((d) => shownZone(d, devices) ?? []));
  const fallback = (zones.find((z) => screened.has(z.key)) ?? zones[0])?.key;
  const zone =
    query.zone === ALL_ZONES
      ? undefined
      : zones.some((z) => z.key === query.zone)
        ? query.zone
        : fallback;
  const first = page.days[0] as string;
  const last = page.days.at(-1) as string;
  const writer = c.rights.has(WRITE);
  const range = pageReadRange(page.days, tz);
  const [read, playlists, labels, windows, items] = await deps.db.tenant(async (t) => {
    const facts = (await listSchedules(t)) as unknown as WindowFacts[];
    const bound = new Set(facts.flatMap((w) => w.agenda_item_id ?? []));
    return [
      await readCalendar(t, {
        from: new Date(range.from),
        to: new Date(range.to),
        zone,
        timeZone: tz,
        revealCrew: c.rights.has("agenda.crew.read"),
      }),
      await loadPlaylists(t),
      await loadAgendaLabels(t),
      facts,
      writer ? await loadAgendaChoices(t, bound) : ([] as AgendaChoice[]),
    ] as const;
  });
  const layouts = await layoutsOf(deps.sources, tenantId);
  const axis = scheduleAxis(read.zones, page.days, tz);
  const calendar = clipCalendar(read, {
    starts_at: columnSpan(first, axis, tz).starts_at,
    ends_at: columnSpan(last, axis, tz).ends_at,
  });
  const model = scheduleModel({
    calendar,
    days: page.days,
    axis,
    zoneNames: new Map(zones.map((z) => [z.key, z.name])),
    playlistNames: new Map(playlists.map((p) => [p.id, p.name])),
    labels,
    nowMs: c.nowMs,
  });
  const day =
    [query.day, model.now?.date].find((d) => d !== undefined && page.days.includes(d)) ?? first;
  const atZone = zones.some((z) => z.key === query.at_zone) ? query.at_zone : (zone ?? fallback);
  const today = localDate(c.nowMs, tz);
  const at = await readWhatPlays(deps, c, { tenantId, layouts }, atZone, {
    // Asked without a day (an old link, or the page's first ask), the event's day today or its first.
    day: query.at_day ?? (days.includes(today) ? today : days[0]),
    time: query.at,
  });
  const names = new Map(playlists.map((p) => [p.id, p.name]));
  const shown = zone ?? ALL_ZONES;
  return scheduleView(c, {
    model,
    calendar,
    zones,
    zone: shown,
    page,
    day,
    playlists: new Map(playlists.map((p) => [p.id, p])),
    at: whatPlaysCard(c, at, {
      zones,
      windows,
      playlists: names,
      layouts: new Map([[LIVING, c.t("layout.living")], ...layouts.map((l) => [l.id, l.name] as const)]), // prettier-ignore
      labels,
      days,
      page: { zone: shown, from: page.days[0] ?? null, day },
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
