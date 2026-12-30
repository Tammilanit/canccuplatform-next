/**
 * The schedule page's side panel (plan #190, S3; mockup 09; #1706, drawings sched-1280 and
 * sched-390): Now for every zone, the break playlists, "Worth a look" (the picked day's gaps and
 * waiting windows, in sentences) and "what plays at…" (#267), closed until asked.
 */
import { dayLabel, html, timeLabel } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { Span, ZoneCalendar } from "../schedule/calendar.js";
import { breakOverlaps } from "./break-overlap.js";
import { zoneInsight } from "./schedule-insights.js";
import type { ScheduleViewData } from "./schedule-view.js";
import type { ViewContext } from "./views.js";

/** Lines of "Worth a look" before "and N more": the panel stays readable on a phone. */
const LIST_MAX = 6;

/** "13:00–14:00"; an end at midnight is 24:00 of the day it ends, as the grid draws it. */
export function timeSpan(c: ViewContext, s: Span): string {
  return `${timeLabel(s.starts_at, c.timeZone)}–${endTime(c, s)}`;
}

function endTime(c: ViewContext, s: Span): string {
  const time = timeLabel(s.ends_at, c.timeZone);
  return time === "00:00" && s.ends_at > s.starts_at ? "24:00" : time;
}

/** "Thu 1 Jan 13:00–14:00"; an end at midnight is 24:00 of the day it ends. */
export function when(c: ViewContext, s: Span): string {
  const day = (iso: string) => dayLabel(iso, c.timeZone);
  const start = `${day(s.starts_at)} ${timeLabel(s.starts_at, c.timeZone)}`;
  const end = endTime(c, s);
  const endDay =
    end === "24:00" ? day(new Date(Date.parse(s.ends_at) - 1).toISOString()) : day(s.ends_at);
  return `${start}–${endDay === day(s.starts_at) ? "" : `${endDay} `}${end}`;
}

/** "18:15", or "midnight" for the end of a day. */
function until(c: ViewContext, iso: string): string {
  const time = timeLabel(iso, c.timeZone);
  return time === "00:00" ? c.t("schedule.midnight") : time;
}

export function side(c: ViewContext, d: ScheduleViewData): Html {
  return html`${nowCard(c, d)}${breaksCard(c, d)}${lookCard(c, d)}${d.at}`;
}

const nameIn = (d: ScheduleViewData, zone: ZoneCalendar, scheduleId: string | null): string => {
  const w = zone.windows.find((x) => x.schedule_id === scheduleId);
  return d.playlists.get(w?.playlist_id ?? "")?.name ?? "";
};
const zoneName = (d: ScheduleViewData, key: string): string =>
  d.zones.find((z) => z.key === key)?.name ?? key;

/** What every zone plays now, until when, and what follows it straight after. */
function nowCard(c: ViewContext, d: ScheduleViewData): Html | string {
  const { t } = c;
  if (d.now === null) return "";
  const range = { starts_at: d.now.from, ends_at: d.now.to };
  const rows = d.now.zones.map((zone) => {
    const i = zoneInsight(zone, c.nowMs, range);
    // The playing window goes on until the winner next changes, over segment edges where
    // another window starts and loses to it; with no change in the read, its end is unknown
    // (#1717), so its segment's end would be a false one.
    const then = i.next?.winner == null ? null : nameIn(d, zone, i.next.winner);
    const text =
      i.now === null
        ? then === null || i.next === null
          ? t("schedule.now_idle")
          : t("schedule.now_idle_then", { time: until(c, i.next.at), next: then })
        : i.next === null
          ? t("schedule.now_on", { playlist: nameIn(d, zone, i.now.winner) })
          : t(then === null ? "schedule.now_plays" : "schedule.now_then", {
              playlist: nameIn(d, zone, i.now.winner),
              time: until(c, i.next.at),
              next: then ?? "",
            });
    return html`<li>
      <h3 class="lanstage-sched__zone">${zoneName(d, zone.zone_key)}</h3>
      <p class="lanstage-small lanstage-muted">${text}</p>
    </li>`;
  });
  return html`<section class="lanstage-card">
    <h2 class="lanstage-card__title">${t("schedule.now")}</h2>
    <ul class="lanstage-sched__rows">
      ${rows}
    </ul>
  </section>`;
}

/** The break playlists of the zones shown, each once; a zone's own named so when zones differ. */
function breaksCard(c: ViewContext, d: ScheduleViewData): Html {
  const { t } = c;
  const minutes = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const length = (s: number) =>
    s % 60 === 0 ? t("schedule.min", { n: s / 60 }) : t("schedule.s", { n: s });
  const lines = new Map<string, string[]>();
  const warnings = new Set<string>();
  for (const zone of d.calendar.zones) {
    for (const b of zone.breaks) {
      const rules = d.playlists.get(b.playlist_id)?.break;
      const hours =
        rules?.window_start_minute == null || rules.window_end_minute == null
          ? t("schedule.break_always")
          : t("schedule.break_hours", {
              start: minutes(rules.window_start_minute),
              end: minutes(rules.window_end_minute),
            });
      const text = t("schedule.break", {
        playlist: d.playlists.get(b.playlist_id)?.name ?? b.playlist_id,
        period: length(b.period_seconds),
        length: length(b.break_seconds),
        hours,
      });
      lines.set(text, [...(lines.get(text) ?? []), zoneName(d, zone.zone_key)]);
    }
    for (const o of breakOverlaps(zone.breaks)) {
      warnings.add(
        t("schedule.break_overlap", {
          a: d.playlists.get(o.a)?.name ?? o.a,
          b: d.playlists.get(o.b)?.name ?? o.b,
          when: when(c, o),
        }),
      );
    }
  }
  const every = d.calendar.zones.length;
  const items = [...lines].map(([text, zones]) =>
    zones.length === every || every < 2 ? text : `${zones.join(", ")}: ${text}`,
  );
  return html`<section class="lanstage-card">
    <h2 class="lanstage-card__title">${t("schedule.breaks")}</h2>
    ${
      items.length === 0
        ? html`<p class="lanstage-small lanstage-muted">${t("schedule.breaks_none")}</p>`
        : html`<ul class="lanstage-sched__rows">
            ${items.map((x) => html`<li>${x}</li>`)}
            ${[...warnings].map((x) => html`<li class="lanstage-sched__warn">${x}</li>`)}
          </ul>`
    }
  </section>`;
}

/** The picked day's gaps and waiting windows of the zones shown, in sentences, in time order. */
export function worthALook(c: ViewContext, d: ScheduleViewData): string[] {
  const { t } = c;
  const from = Date.parse(d.look.starts_at);
  const to = Date.parse(d.look.ends_at);
  const items: { at: number; text: string }[] = [];
  for (const zone of d.calendar.zones) {
    const i = zoneInsight(zone, c.nowMs, d.look);
    // The calendar may hold the next day too (days side by side): a gap ends with the day.
    for (const g of i.gaps) {
      const end = Math.min(Date.parse(g.ends_at), to);
      if (end <= Date.parse(g.starts_at)) continue;
      items.push({
        at: Date.parse(g.starts_at),
        text: t("schedule.gap", {
          zone: zoneName(d, zone.zone_key),
          start: timeLabel(g.starts_at, c.timeZone),
          end: until(c, new Date(end).toISOString()),
        }),
      });
    }
    for (const x of i.conflicts) {
      const start = Math.max(Date.parse(x.starts_at), from);
      const end = Math.min(Date.parse(x.ends_at), to);
      if (end <= start) continue;
      items.push({
        at: start,
        text: t("schedule.waits", {
          loser: nameIn(d, zone, x.loser),
          winner: nameIn(d, zone, x.winner),
          time: until(c, new Date(end).toISOString()),
        }),
      });
    }
  }
  return items.sort((a, b) => a.at - b.at).map((x) => x.text);
}

function lookCard(c: ViewContext, d: ScheduleViewData): Html {
  const { t } = c;
  const items = worthALook(c, d);
  const shown = items.slice(0, LIST_MAX).map((x) => html`<li>${x}</li>`);
  const more =
    items.length > LIST_MAX
      ? html`<li class="lanstage-muted">${t("schedule.more", { n: items.length - LIST_MAX })}</li>`
      : "";
  return html`<section class="lanstage-card">
    <h2 class="lanstage-card__title">${t("schedule.look")}</h2>
    ${
      items.length === 0
        ? html`<p class="lanstage-small lanstage-muted">${t("schedule.look_none")}</p>`
        : html`<ul class="lanstage-sched__rows">
            ${shown}${more}
          </ul>`
    }
  </section>`;
}
