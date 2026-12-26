/**
 * What each box shows at a tick (contracts/screen.md, The Director; sheets 9 and 13): a widget of
 * a region's rotation as drawn, the turn a box held back by the choreographer keeps, and the hero
 * and the rail joined on what the boxes show, a rail the join empties showing its idle choice.
 */
import { agendaOf, heroCountdownOf, joinHeroAndRail } from "./hero-rail.js";
import { idleOf, zoneNameOf } from "./idle.js";
import { lowerThirdAt } from "./lower-third.js";
import { newsTurns } from "./news.js";
import { placedOnce } from "./pool-place.js";
import { hoursPage, nextOnly, withStateText } from "./run-of-show.js";
import { orderAt, shownAt } from "./rotation.js";
import type { Shown } from "./idle.js";
import type { Region, ScreenState, WidgetState } from "./state.js";
import type { View } from "./widget.js";
import { dimsOffline, identity, liveView, shownView } from "./widget.js";

/** What a box shows: a widget, a claim or its idle choice; `collapse` gives its cells away. */
export type Choice = Shown | "collapse" | null;

/** The rotation's index a key names (`${index}:…`), or null for a claim or the idle choice. */
export function turnIndexOf(shown: Choice | undefined): number | null {
  if (typeof shown !== "object" || shown === null) return null;
  const turn = shown.key.slice(0, shown.key.indexOf(":"));
  return /^\d+$/.test(turn) ? Number(turn) : null;
}

/** Widget `index` of `r`'s rotation as the box draws it at `now`; undefined when there is none. */
export function turnShown(
  r: Region,
  index: number,
  state: ScreenState,
  now: number,
): Shown | undefined {
  const w = r.widgets[index];
  if (w === undefined) return undefined;
  const live = liveView(w.widget, w.view, now, state.tenant.time_zone);
  const shown = shownView(w.widget, live, now);
  // The header names the zone beside the event (mockup 02); the state has it, the logo's view not.
  // A run of show too small for its Hours page draws Next alone (run-of-show.ts).
  const view =
    w.widget === "logo"
      ? { ...shown, ...zoneNameOf(r, state) }
      : w.widget === "agenda_now"
        ? nextOnly(r, withStateText(shown), state.layout, now, state.tenant.time_zone)
        : shown;
  // The run of show's Hours page is the coming hours' line, drawn by its own template (#1088).
  const hours = w.widget === "agenda_now" ? hoursPage(r, view, state.layout, now) : null;
  if (hours !== null) {
    const line = shownView("agenda_timeline", liveView("agenda_timeline", hours, now, state.tenant.time_zone), now); // prettier-ignore
    return {
      key: `${String(index)}:hours:${identity("agenda_timeline", line)}`,
      type: "agenda_timeline",
      template: null,
      view: line,
      dims: dimsOffline("agenda_timeline"),
    };
  }
  // A ticker's new text is a new thing to show, so it fades in (the calm fading line, L13);
  // so are a new photo and a new playlist frame.
  const text = w.widget === "ticker" ? JSON.stringify(view.text) : identity(w.widget, view);
  return {
    key: `${String(index)}:${text}`,
    type: w.widget,
    template: w.template ?? null,
    view,
    dims: dimsOffline(w.widget),
  };
}

/**
 * The turn `drawn` names, with its view as it is now: what a box the choreographer holds back
 * shows, so new data for it (a removed photo) still lands. Undefined when that turn is gone,
 * also when it has left the rotation: an empty widget is skipped and an emptying region never
 * waits (contracts/screen.md, The Director), so the box goes straight on to its next choice.
 */
export function heldShown(
  r: Region,
  drawn: Shown,
  state: ScreenState,
  now: number,
): Choice | undefined {
  const index = turnIndexOf(drawn);
  // A pool box's graphs take part through the first's places (rotation.ts).
  const takes = index !== null && (r.order.includes(index) || (r.graphs ?? []).includes(index));
  if (index !== null) return takes ? turnShown(r, index, state, now) : undefined;
  return drawn.key.startsWith("idle:") ? idleOf(r, state) : undefined;
}

/**
 * The types with one event-wide source, so two boxes of the type show the same thing; a ticker's
 * or a countdown's text differs per entry (and the hero and the rail's run of show are joined
 * apart in hero-rail.ts).
 */
const ONE_SOURCE = new Set([
  "food_status",
  "agenda_timeline",
  "leaderboard",
  "now_playing",
  "stats",
]);

/**
 * Whether a view of a one-source type repeats the hero's source `id` ("" for none named). The
 * standings are one source per tournament (#1495, D9), but they are apart only when both name a
 * tournament: Moments' standings name none, so they repeat any tournament's.
 */
function sameSource(type: string, view: View, id: string): boolean {
  const own = identity(type, view);
  return id === "" || own === "" || own === id;
}

/** A QR the box shows now: its own QR handoff, or an order's join code (the food item, a claim). */
function showsQr(c: Choice | undefined): boolean {
  if (typeof c !== "object" || c === null) return false;
  const code = (v: unknown) =>
    typeof v === "object" &&
    v !== null &&
    typeof (v as { image_url?: unknown }).image_url === "string";
  return code(c.view.qr) || code(c.view.join);
}

/**
 * The hub QR: a `qr` whose view is marked `hub` (contracts/screen.md, Header and hub QR). A state
 * composed before the mark had the hub's /notify/ as its url, and a player newer than its screen's
 * last state still reads it so until the next state comes.
 */
function isHubQr(w: WidgetState | undefined): boolean {
  if (w?.widget !== "qr") return false;
  const url = w.view.url;
  return (
    w.view.hub === true ||
    (typeof url === "string" && new URL(url, "http://x").pathname === "/notify/")
  );
}

/**
 * One place at a time (#787 D7), in the hero and nowhere else (#900 D): while the hero shows
 * something, a rotation's turn or a claim, a box whose turn or claim shows the same goes on to its
 * next item, or its idle choice, for every kind of box. The same is a type with one event-wide
 * source (the food item, also as Moments' pizza moment), the hero's own claim, or the same photo
 * or slide. A QR shows once too (D14): while the hero shows one, the hub QR leaves its turn to the
 * next item. The claims-only boxes (`full`, `overlay`) are no boxes of the rotation.
 */
function onePlace(
  regions: readonly Region[],
  choices: readonly Choice[],
  state: ScreenState,
  now: number,
): Choice[] {
  const h = regions.findIndex((r) => r.role === "hero");
  const hero = choices[h];
  if (h === -1 || typeof hero !== "object" || hero === null) return [...choices];
  const heroQr = showsQr(hero);
  const heroAt = turnIndexOf(hero);
  // The slideshow's band says the food for its 15 s, so the food box leaves meanwhile (D6a).
  const band =
    hero.type === "playlist" && heroAt !== null
      ? lowerThirdAt(regions[h] as Region, state, now, heroAt)
      : null;
  // Each one-source type the hero shows, with the source it names ("" for any).
  const left = new Map<string, string>();
  for (const type of [hero.type, band?.kind.startsWith("food_") === true ? "food_status" : ""]) {
    if (ONE_SOURCE.has(type)) left.set(type, type === hero.type ? identity(type, hero.view) : "");
  }
  const heroClaim = hero.key.startsWith("claim:") ? hero.key : null;
  const heroId = identity(hero.type, hero.view);
  const same = (type: string, view: View, id = left.get(type)): boolean =>
    (id !== undefined && sameSource(type, view, id)) ||
    (type === hero.type && heroId !== "" && identity(type, view) === heroId);
  const zone = state.zone?.key ?? "";
  return choices.map((c, i) => {
    const r = regions[i];
    if (i === h || r === undefined || typeof c !== "object" || c === null) return c;
    if (r.role === "full" || r.role === "overlay") return c;
    const at = turnIndexOf(c);
    const claimed = c.key.startsWith("claim:");
    if (at === null && !claimed) return c;
    // Only the hub QR, and only where it takes turns: a part of nothing else keeps its fixed QR.
    const skipsQr =
      at !== null &&
      heroQr &&
      isHubQr(r.widgets[at]) &&
      r.order.some((j) => !isHubQr(r.widgets[j]));
    if (!skipsQr && !same(c.type, c.view) && c.key !== heroClaim) return c;
    // A claim gives the box back to its rotation as the clock has it; a turn goes on to the next.
    const from = at ?? shownAt(r, zone, now).index;
    const order = orderAt(r, now);
    const pos = from === null ? -1 : order.indexOf(from);
    const cycle =
      pos === -1
        ? [...order]
        : [...order.slice(at === null ? pos : pos + 1), ...order.slice(0, pos)];
    // As the box would draw it: a playlist has moved on to `next_item` by itself, maybe the hero's.
    const gone = (j: number) => {
      const w = r.widgets[j];
      if (w === undefined) return true;
      const live = liveView(w.widget, w.view, now, state.tenant.time_zone);
      return same(w.widget, live) || (heroQr && isHubQr(w));
    };
    const other = cycle.find((j) => !gone(j));
    return (other === undefined ? undefined : turnShown(r, other, state, now)) ?? idleOf(r, state);
  });
}

/**
 * The boxes' choices as one Pulse (hero-rail.ts). A rail the join leaves without a row shows its
 * idle choice, never an empty card, and never the hero's own item again.
 */
export function joinedShown(
  regions: readonly Region[],
  choices: readonly Choice[],
  state: ScreenState,
  now: number,
  fixed: ReadonlySet<number> = new Set(),
): Choice[] {
  // News first, then the hero's one place, then one widget once a screen (#923 D10, D11).
  const turn = (r: Region, i: number): Choice => turnShown(r, i, state, now) ?? null;
  const newsed = newsTurns(regions, choices, state.zone?.key ?? "", now, turn);
  const placed = placedOnce(
    regions,
    onePlace(regions, newsed, state, now),
    state,
    turn,
    now,
    fixed,
  );
  const joined = joinHeroAndRail(
    placed.map((s, i) => {
      const r = regions[i];
      if (typeof s !== "object" || s === null || r === undefined) return null;
      return { ...s, role: r.role, agenda: agendaOf(r) };
    }),
    state.tenant.time_zone,
  );
  const hero = heroCountdownOf(joined)?.view ?? null;
  return regions.map((r, i) => {
    const part = joined[i];
    const own = placed[i];
    const emptied =
      part?.view.empty === true && !(typeof own === "object" && own?.view.empty === true);
    const shown = emptied ? idleOf(r, state, hero) : (part ?? own ?? null);
    // A ticker with no line of its own hides (#977): its logo only repeated the header's name.
    const idleTicker =
      r.role === "ticker" && typeof shown === "object" && shown?.key === "idle:logo";
    return idleTicker ? "collapse" : shown;
  });
}
