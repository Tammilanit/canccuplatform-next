/**
 * The Studio's schedule page (plan #190, S2–S3; mockup 09; #1706, drawings sched-1280 and
 * sched-390): the zone and day pickers and Add window in one row, a key to what the calendar
 * draws, the calendar on the hours that matter, and beside it Now, Breaks, Worth a look and "what
 * plays at…". Where the days do not fit side by side at a readable width (every zone, or many days)
 * one day shows, picked with the day picker; a few days of one zone stay side by side, and a phone
 * shows one of them. A block is its window's run: filled where it plays, dashed where it waits for
 * another, each stretch with its own words, and the rest on hover (its title) or tap (a popover,
 * which needs no script). For writers (#267) the page adds the window editor: the button, the
 * dialog, an Edit button in each popover, and the marks static/studio-schedule.js drags by (a
 * weekly window's block, its lower edge, each column's date and lane's zone, the axis's minutes);
 * a bound window moves with its item, so it only opens. The Studio's CSP refuses inline styles, so
 * places go into the page's nonce'd style block, keyed by id, as numbers only.
 */
import { attrs, dayLabel, emptyState, html, timeLabel } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { PlaylistView } from "../content/playlists.js";
import type { Calendar } from "../content/calendar.js";
import type { Span } from "../schedule/calendar.js";
import type { Axis } from "./schedule-axis.js";
import { placement } from "./calendar-pointer.js";
import type { ScheduleBlock, ScheduleModel } from "./schedule-model.js";
import type { EditorView } from "./schedule-editor.js";
import { blockPieces, coveredHours, shortName } from "./schedule-pieces.js";
import { side, timeSpan, when } from "./schedule-side.js";
import { STUDIO } from "./views.js";
import type { ViewContext, ZoneSummary } from "./views.js";

/** The `zone` of the page that shows every zone. */
export const ALL_ZONES = "all";

export interface ScheduleViewData {
  model: ScheduleModel;
  /** The calendar of the zones the grid shows. */
  calendar: Calendar;
  /** Every zone of the event, for the picker. */
  zones: readonly ZoneSummary[];
  /** The zone shown, or `ALL_ZONES`. */
  zone: string;
  /** The event's days, for the day picker. */
  days: readonly string[];
  /** The day picked: the one shown, or on a phone the one of the days side by side. */
  day: string;
  /** Whether one day shows at a time, with the day picker on a PC too. */
  oneDay: boolean;
  /** The picked day's column: "Worth a look" speaks of it. */
  look: Span;
  /** Every zone's calendar from now, for Now; null outside the event's days. */
  now: Calendar | null;
  playlists: ReadonlyMap<string, Pick<PlaylistView, "name" | "break">>;
  /** The "what plays at…" card. */
  at: Html;
  /** The window editor, for holders of `screen.content.write` only. */
  editor: EditorView | null;
}

const ID = "lanstage-sched-";

/** A date column's label, read at noon UTC so no time zone moves it to another day. */
const dateLabel = (date: string): string => dayLabel(`${date}T12:00:00Z`, "UTC");

/**
 * Places an element between two minutes of `within` (the axis by default), and across.
 */
type Place = (
  id: string,
  start: number,
  end: number,
  o?: { across?: [number, number]; within?: [number, number] },
) => void;

export function scheduleView(c: ViewContext, d: ScheduleViewData): { body: Html; style: string } {
  const { axis } = d.model;
  const rules = [`#${ID}0{--lanstage-sched-hours:${(axis.endMinute - axis.startMinute) / 60}}`];
  const place: Place = (id, start, end, o = {}) => {
    const [from, to] = o.within ?? [axis.startMinute, axis.endMinute];
    const p = placement(start, end, from, to);
    const x = o.across === undefined ? "" : `;left:${pct(o.across[0])}%;width:${pct(o.across[1])}%`;
    rules.push(`#${id}{top:${pct(p.top)}%;height:${pct(p.height)}%${x}}`);
  };
  const empty = d.model.days.every((day) => day.lanes.every((l) => l.blocks.length === 0));
  const body = html`<div class="lanstage-sched">
    ${toolbar(c, d)}
    <div class="lanstage-sched__layout">
      <div class="lanstage-sched__main">
        ${
          empty
            ? emptyState({
                icon: "calendar",
                title: c.t("schedule.empty_title"),
                text: c.t("schedule.empty_text"),
              })
            : ""
        }
        ${legend(c)} ${grid(c, d, place, rules)}
      </div>
      <aside class="lanstage-sched__side">${side(c, d)}</aside>
    </div>
    ${d.editor?.dialog ?? ""}
  </div>`;
  return { body, style: rules.join("") };
}

const pct = (n: number): string => n.toFixed(4);

/** The page's address for a zone and a day; "what plays at…" keeps its own fields. */
export function scheduleLink(q: { zone: string; day?: string | undefined }): string {
  const params = new URLSearchParams({ zone: q.zone });
  if (q.day !== undefined) params.set("day", q.day);
  return `${STUDIO}schedule?${params.toString()}`;
}

/** The zone and day pickers (the kit's chips as one group each) and Add window, in one row. */
function toolbar(c: ViewContext, d: ScheduleViewData): Html {
  const { t } = c;
  const chip = (label: string, href: string, current: boolean) =>
    html`<a${attrs({ class: "lanstage-chip", href, "aria-current": current ? "page" : undefined })}>${label}</a>`; // prettier-ignore
  const zone = (label: string, key: string) =>
    chip(label, scheduleLink({ zone: key, day: d.day }), key === d.zone);
  const days =
    d.days.length < 2
      ? ""
      : html`<nav${attrs({ class: `lanstage-chips lanstage-sched__pick${d.oneDay ? "" : " lanstage-sched__pick--phone"}`, "aria-label": t("schedule.day") })}>
          ${d.days.map((day) => chip(dateLabel(day), scheduleLink({ zone: d.zone, day }), day === d.day))}
        </nav>`;
  return html`<div class="lanstage-sched__bar">
    <nav class="lanstage-chips lanstage-sched__pick" aria-label="${t("schedule.zone_filter")}">
      ${d.zones.map((z) => zone(z.name, z.key))}${zone(t("schedule.all_zones"), ALL_ZONES)}
    </nav>
    ${days}
    <span class="lanstage-sched__add">${d.editor?.add ?? ""}</span>
  </div>`;
}

function legend(c: ViewContext): Html {
  const { t } = c;
  const item = (kind: string, label: string) =>
    html`<li>
      <span class="lanstage-sched__swatch lanstage-sched__swatch--${kind}"></span>${label}
    </li>`;
  return html`<ul class="lanstage-sched__legend" aria-label="${t("schedule.legend")}">
    ${item("wins", t("schedule.legend_wins"))}${item("loses", t("schedule.legend_loses"))}${item(
      "break",
      t("schedule.breaks_band"),
    )}
  </ul>`;
}

/** The hour labels down the gutter: "07:00" … "23:00", "00:00" … past midnight; none under the badge. */
function hours(axis: Axis, covered: (hour: number) => boolean): Html[] {
  const out: Html[] = [];
  for (let m = axis.startMinute; m < axis.endMinute; m += 60) {
    const label = `${String((m / 60) % 24).padStart(2, "0")}:00`;
    out.push(html`<span${attrs({ class: covered(m) ? "lanstage-sched__hour--covered" : undefined })}>${label}</span>`); // prettier-ignore
  }
  return out;
}

function grid(c: ViewContext, d: ScheduleViewData, place: Place, rules: string[]): Html {
  const { t } = c;
  const { model } = d;
  const first = model.days[0]?.date ?? d.day;
  const last = model.days.at(-1)?.date ?? d.day;
  const many = d.calendar.zones.length > 1;
  // One day of one zone needs no head: the pickers say which.
  const headed = !d.oneDay || many;
  let n = 0;
  const next = () => `${ID}${(n += 1)}`;
  // One now line across its day, and one badge with the time in the gutter beside it.
  let badge: Html | string = "";
  let nowId = "";
  let covered: (hour: number) => boolean = () => false;
  if (model.now !== null) {
    const top = pct(
      placement(model.now.minute, model.now.minute, model.axis.startMinute, model.axis.endMinute)
        .top,
    );
    const badgeId = next();
    nowId = next();
    rules.push(`#${badgeId}{top:${top}%}`, `#${nowId}{top:${top}%}`);
    // A phone hides the badge off the day it shows, and then labels every hour (the CSS); a PC
    // shows it beside the days side by side, whichever is picked (#1717).
    const off = model.now.date === d.day ? "" : " lanstage-sched__now-badge--off";
    covered = coveredHours(model.now.minute);
    const time = timeLabel(new Date(c.nowMs).toISOString(), c.timeZone);
    badge = html`<span${attrs({ id: badgeId, class: `lanstage-sched__now-badge${off}` })}>${t("schedule.now_line", { time })}</span>`; // prettier-ignore
  }
  const columns = model.days.map((day) => {
    const lanes = day.lanes.map((lane) => {
      const bands = lane.breaks.map((b) => {
        const id = next();
        place(id, b.startMinute, b.endMinute);
        return html`<div${attrs({ id, class: "lanstage-sched__break" })}></div>`;
      });
      const blocks = lane.blocks.map((block) =>
        blockView(c, block, lane.blocks, next, place, d.editor !== null),
      );
      return html`<div class="lanstage-sched__lane" data-zone="${lane.zoneKey}">
        ${bands}
        <div class="lanstage-sched__blocks">${blocks}</div>
      </div>`;
    });
    const now =
      model.now?.date === day.date
        ? html`<div${attrs({ id: nowId, class: "lanstage-sched__now" })}></div>`
        : "";
    const off = day.date === d.day ? "" : " lanstage-sched__day--off";
    const head = !headed
      ? ""
      : d.oneDay
        ? html`<p class="lanstage-sched__head lanstage-sched__lane-names">
            ${day.lanes.map((l) => html`<span>${l.zoneName}</span>`)}
          </p>`
        : html`<div class="lanstage-sched__head">
            <h2 class="lanstage-sched__date">${dateLabel(day.date)}</h2>
          </div>`;
    return html`<section class="lanstage-sched__day${off}" data-date="${day.date}">
      ${head}
      <div class="lanstage-sched__body">${lanes}${now}</div>
    </section>`;
  });
  return html`<div
    class="lanstage-sched__scroll"
    role="region"
    tabindex="0"
    aria-label="${t("schedule.calendar", { first: dateLabel(first), last: dateLabel(last) })}"
  >
    <div${attrs({ id: `${ID}0`, class: `lanstage-sched__grid${headed ? "" : " lanstage-sched__grid--bare"}${d.editor === null ? "" : " lanstage-sched__grid--edit"}`, "data-axis": `${model.axis.startMinute} ${model.axis.endMinute}` })}>
      <div class="lanstage-sched__gutter">
        ${headed ? html`<div class="lanstage-sched__head"></div>` : ""}
        <div class="lanstage-sched__hours">
          <div aria-hidden="true">${hours(model.axis, covered)}</div>
          ${badge}
        </div>
      </div>
      ${columns}
    </div>
  </div>`;
}

function blockView(
  c: ViewContext,
  block: ScheduleBlock,
  lane: readonly ScheduleBlock[],
  next: () => string,
  place: Place,
  editable: boolean,
): Html {
  const { t } = c;
  const id = next();
  const pop = `${id}-about`;
  place(id, block.startMinute, block.endMinute, {
    across: [(block.column / block.columns) * 100, 100 / block.columns],
  });
  const span = timeSpan(c, { starts_at: block.startsAt, ends_at: block.endsAt });
  const second = [t("schedule.priority", { n: block.priority }), boundNote(c, block)].filter(
    (x) => x !== null,
  );
  const within: [number, number] = [block.startMinute, block.endMinute];
  const all = blockPieces(
    block,
    {
      waits: (playlist) => t("schedule.waits_for", { playlist }),
      span: (starts_at, ends_at) => timeSpan(c, { starts_at, ends_at }),
    },
    lane,
  );
  const pieces = all.map((p, i) => {
    const pid = next();
    // A stretch takes the free room beside its block's sub-column, in widths of the block (#1717).
    const wide = p.from !== block.column || p.to !== block.column;
    place(pid, p.startMinute, p.endMinute, {
      within,
      ...(wide ? { across: [(p.from - block.column) * 100, (p.to - p.from + 1) * 100] } : {}), // prettier-ignore
    });
    const cls = [
      `lanstage-sched__piece lanstage-sched__piece--${p.kind}`,
      i === 0 && block.continuesBefore ? "lanstage-sched__piece--from-before" : "",
      i === all.length - 1 && block.continuesAfter ? "lanstage-sched__piece--to-after" : "",
    ];
    const [one, two] = p.lines;
    const short = one === undefined ? null : shortName(block.playlistName, one);
    const first =
      short === null
        ? html`<span class="lanstage-sched__line">${one}</span>`
        : html`<span class="lanstage-sched__line lanstage-sched__line--short"
            ><span class="lanstage-sched__name">${short.name}</span>${
              short.rest === "" ? "" : html`<span class="lanstage-sched__rest">${short.rest}</span>`
            }</span
          >`;
    const lines =
      one === undefined
        ? ""
        : html`${first}${
            two === undefined
              ? ""
              : html`<span class="lanstage-sched__line lanstage-sched__more">${two}</span>`
          }`;
    return html`<span id="${pid}" class="${cls.filter(Boolean).join(" ")}">${lines}</span>`;
  });
  const losing = block.losing.map((l) =>
    t("schedule.loses_at", {
      when: timeSpan(c, { starts_at: l.startsAt, ends_at: l.endsAt }),
      playlist: l.to,
      rule: t(`schedule.lost.${l.lostOn}`),
    }),
  );
  const notes = [
    block.continuesBefore ? t("schedule.from_before") : null,
    block.continuesAfter ? t("schedule.to_after") : null,
  ].filter((x) => x !== null);
  const title = [`${block.playlistName} · ${span}`, second.join(" · "), ...losing].join("\n");
  // A run carried over from the day before has its start off this column: it opens, never drags.
  const drags = editable && block.boundTo === null && !block.continuesBefore;
  const edit = editable
    ? html`<button${attrs({
        class: "lanstage-button lanstage-button--secondary lanstage-button--sm",
        type: "button",
        "data-window-edit": block.scheduleId,
      })}>${t("window.edit")}</button>`
    : "";
  return html`<button${attrs({
    id,
    type: "button",
    class: "lanstage-sched__block",
    popovertarget: pop,
    title,
    "data-window": editable ? block.scheduleId : undefined,
    "data-drag": drags,
  })}>
      ${pieces}
      ${
        drags && !block.continuesAfter
          ? html`<span class="lanstage-sched__resize" data-resize aria-hidden="true"></span>`
          : ""
      }
    </button>
    <div${attrs({ id: pop, class: "lanstage-sched__about", popover: true })}>
      <h3 class="lanstage-card__title">${block.playlistName}</h3>
      <p>${when(c, { starts_at: block.startsAt, ends_at: block.endsAt })}</p>
      <p class="lanstage-small lanstage-muted">${[...second, ...notes].join(" · ")}</p>
      ${
        losing.length === 0
          ? ""
          : html`<ul class="lanstage-sched__list">
              ${losing.map((x) => html`<li>${x}</li>`)}
            </ul>`
      }
      ${edit}
    </div>`;
}

/** For a bound window, the run-of-show item it follows; a crew item stays unnamed without the right. */
function boundNote(c: ViewContext, block: ScheduleBlock): string | null {
  if (block.boundTo === null) return null;
  if (block.boundTo.title !== null) return c.t("schedule.while", { title: block.boundTo.title });
  return block.boundTo.crew ? c.t("schedule.while_crew") : c.t("schedule.while_item");
}
