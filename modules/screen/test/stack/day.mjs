// Where the demo fixture's run of show sits (#400): a day around now with one item running and one
// delayed, on the event's date whatever the hour the run starts, and two items the next day, so the
// day view's switch has two days. The day view sorts an item by the date of its start in the
// event's zone (#891), so the day is placed in it. On the CI stack that zone is one where the stack
// starts at 14:xx (deploy/compose.ci.yml, #1577), so the squeeze below is for other stacks.

const MIN = 60_000;
const DAY = 24 * 60;
/**
 * Title, kind, start and end in minutes from the quarter hour before now, place, delay. The
 * running Dinner's delay moves only its end, which the day view shows as its slip, so the day
 * always has a delayed row; the semis, delayed before it starts, also shows its planned time.
 */
const TODAY = [
  ["Doors open", "doors", -240, -180, "Entrance", 0],
  ["Opening ceremony", "activity", -180, -150, "Stage", 0],
  ["Demo Game Cup, group stage", "tournament", -150, -45, "Stage", 0],
  ["Dinner", "meal", -30, 45, "Café", 10],
  ["Demo Game Cup, semis", "tournament", 60, 150, "Stage", 15],
  ["Board games corner", "activity", 90, 180, "Café", 0],
  ["Pub quiz", "activity", 150, 210, "Café", 0],
  ["Demo Game Cup, grand final", "tournament", 180, 270, "Stage", 0],
];
/** The next day's, in minutes from its midnight. */
const TOMORROW = [
  ["Breakfast", "meal", 8 * 60, 9 * 60 + 30, "Café", 0],
  ["Demo Game Cup, awards", "activity", 11 * 60, 11 * 60 + 30, "Stage", 0],
];
// The room TODAY takes either side of the quarter hour: back to its first start, on to its last.
const BEFORE = 240;
const AHEAD = 180;

/**
 * The fixture's items with their times for a run at `now` (ms). Near either end of the day TODAY
 * is squeezed to fit between midnight and the quarter hour, or between the next quarter hour
 * (after now, so the semis has not started when it is delayed) and the next midnight. Dinner keeps
 * its end, so it still runs while the screenshots are taken. At midnight itself the items over by
 * now go to the day before, and in the last quarter hour of a day those ahead go to the next.
 */
export function placeDay(now, zone = "UTC") {
  // Placed on the event's wall clock, then moved back by its offset; zones' offsets are whole
  // quarter hours, so the quarter hour is the same on either clock.
  const offset = offsetOf(zone, now);
  const quarter = Math.floor((now + offset) / (15 * MIN)) * 15 * MIN;
  const midnight = Math.floor(quarter / (DAY * MIN)) * DAY * MIN;
  const before = (quarter - midnight) / MIN;
  const room = Math.max(0, DAY - before - 16);
  const past = before === 0 ? 1 : Math.min(1, before / BEFORE);
  const ahead = room >= AHEAD ? 1 : room / AHEAD;
  const at = (minutes) => new Date(quarter - offset + minutes * MIN).toISOString();
  const today = TODAY.map(([title, kind, start, end, location, delay]) => {
    let from, to, by;
    if (end <= 0) [from, to, by] = [Math.round(start * past), Math.round(end * past), delay];
    else if (start < 0) [from, to, by] = [Math.max(Math.round(start * past), -before), end, delay];
    else if (ahead === 1) [from, to, by] = [start, end, delay];
    else {
      from = 15 + Math.round(start * ahead);
      to = from + Math.max(5, Math.round((end - start) * ahead));
      by = delay && Math.max(1, Math.round(delay * ahead));
    }
    return { title, kind, starts_at: at(from), ends_at: at(to), location, delay: by };
  });
  const next = (minutes) => new Date(midnight - offset + (DAY + minutes) * MIN).toISOString();
  const tomorrow = TOMORROW.map(([title, kind, start, end, location, delay]) => ({
    title,
    kind,
    starts_at: next(start),
    ends_at: next(end),
    location,
    delay,
  }));
  return [...today, ...tomorrow];
}

/** How far `zone`'s wall clock is ahead of UTC at `at` (ms), in ms. */
export function offsetOf(zone, at) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(new Date(at));
  const part = (type) => Number(parts.find((p) => p.type === type).value);
  const wall = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"));
  return wall - Math.floor(at / MIN) * MIN;
}

/**
 * TODAY's items at their own times from the quarter hour before `now`, never squeezed before
 * midnight, as the module read gives them to compose: the coming hours' view (handed.mjs,
 * `withComingHours`) draws its line from them, so it shows blocks at any hour, past midnight too.
 */
export function aroundNow(now) {
  const quarter = Math.floor(now / (15 * MIN)) * 15 * MIN;
  const at = (minutes) => new Date(quarter + minutes * MIN).toISOString();
  return TODAY.map(([title, kind, start, end, location], n) => ({
    id: `ai_${String(n)}`,
    title,
    kind,
    starts_at: at(start),
    ends_at: at(end),
    delay_minutes: 0,
    location,
    visibility: "public",
    status: "scheduled",
    zone: null,
  }));
}
