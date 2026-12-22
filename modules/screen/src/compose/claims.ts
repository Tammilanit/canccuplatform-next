/**
 * Moments' overrides as claims on a zone's regions (contracts/screen.md, Moments drive it:
 * claims; plan #109, S12). Placement is a pure function of the regions and the active overrides,
 * so every screen of a zone agrees and a renewal (a later `expires_at`) moves nothing.
 */
import type { RegionView } from "./build.js";
import type { Role } from "./layouts.js";

export interface Sound {
  cue: string | null;
  url: string | null;
  volume?: number;
  play: "once" | "loop";
}

export interface Step {
  template: string;
  content: Record<string, unknown>;
  duration_ms: number;
  sound?: Sound | null;
  /** Additive (#114, D9): how the step enters (`cut`, `fade`, `rise`, `slide`, `flash`). */
  transition?: string;
  /** Additive (#114, SD5): the step's cue picture, drawn from the step's start. */
  effect?: Effect | null;
}

const TRANSITIONS = ["cut", "fade", "rise", "slide", "flash"];

/** An override as Screen keeps it: the fields it draws and places by, its lifetime resolved. */
export interface Override {
  id: string;
  kind: "takeover" | "block" | "overlay";
  zones: string[];
  rank: number;
  template: string;
  content: Record<string, unknown>;
  starts_at: string;
  ends_at: string | null;
  regions: string[] | null;
  /** The override's own, else `starts_at` plus `ttl_seconds`, else null. */
  expires_at: string | null;
  sound: Sound | null;
  steps: Step[] | null;
  on_end: "resume" | "next";
  /** Moments' cue picture for the claim's box (contracts/screen.md, Cue effects), or null. */
  effect: Effect | null;
  /** The grow rule (#780): the hero counts only at this share of the grid or more; null: any. */
  hero_min_share: number | null;
  /** The ticker keeps running under it at full screen (#780). */
  keep_ticker: boolean;
  /**
   * The header stays drawn above it at full screen: Screen's own tournament claim only (#948),
   * never an override's field, so Moments' takeovers keep the whole screen.
   */
  keep_header?: boolean;
  /**
   * On a layout whose hero is its main box (Pulse), the hero before `full`, and the rail plays
   * Playing now meanwhile: Screen's own tournament claim only (#1089, r2-10d), never an override's.
   */
  main_hero?: boolean;
  /** `source.module`: a pizza-sourced announcement shows the food box beside it (#780). */
  source_module: string | null;
  /** `source.ref`: an announcement's card and its ticker line share it (#899). */
  source_ref: string | null;
  /** The widget types that would repeat it (#787 D7): left out of the other regions meanwhile. */
  covers: string[];
  /** Screen's tournament claim's tournament: a box tied to another one repeats nothing (D9). */
  covers_tournament?: string;
}

export interface Effect {
  name: string;
  hold_seconds: number;
  fade_seconds: number;
}

/** `Claim` of contracts/screen.openapi.yaml. */
export interface Claim {
  override_id: string;
  hidden: boolean;
  role: Role;
  rank: number;
  template: string;
  content: Record<string, unknown>;
  steps: Step[] | null;
  sound: Sound | null;
  on_end: "resume" | "next";
  starts_at: string;
  ends_at: string | null;
  expires_at: string | null;
  /** Only when the override has one, so a claim without stays as it was. */
  effect?: Effect;
  /** Only when true (#780): the player leaves the ticker drawn under this takeover. */
  keep_ticker?: true;
  /** Only when true (#948): the player leaves the header drawn above this takeover. */
  keep_header?: true;
  /** A full-screen announcement's nearby content (#780, zone-claims.ts); absent otherwise. */
  aside?: { widget: string; view: Record<string, unknown> };
}

const KINDS = ["takeover", "block", "overlay"] as const;
const DEFAULT_CHAIN: Record<Override["kind"], Role[]> = {
  takeover: ["full"],
  block: ["hero", "rail", "ticker"],
  overlay: ["overlay"],
};
/** The regions a claim asks for, in order: its own, else its kind's. */
export const chainOf = (o: Override): string[] => o.regions ?? DEFAULT_CHAIN[o.kind];
/** The roles a claim may take; `header` and `backdrop` are never claimed. */
const CLAIMABLE = new Set<string>(["full", "hero", "rail", "venue_rail", "ticker", "overlay"]);

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));
const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");
const nullable = (v: unknown, check: (v: unknown) => boolean): boolean =>
  v === undefined || v === null || check(v);

function soundOf(v: unknown): Sound | null | undefined {
  if (v === undefined || v === null) return null;
  if (!isObject(v) || (v.play !== "once" && v.play !== "loop")) return undefined;
  if (!nullable(v.cue, (x) => typeof x === "string")) return undefined;
  if (!nullable(v.url, (x) => typeof x === "string")) return undefined;
  const volume = v.volume;
  if (volume !== undefined && !(typeof volume === "number" && volume >= 0 && volume <= 1)) {
    return undefined;
  }
  return {
    cue: (v.cue as string | undefined) ?? null,
    url: (v.url as string | undefined) ?? null,
    ...(volume === undefined ? {} : { volume }),
    play: v.play,
  };
}

function stepOf(v: unknown): Step | undefined {
  if (!isObject(v) || typeof v.template !== "string" || !isObject(v.content)) return undefined;
  const ms = v.duration_ms;
  if (!(Number.isInteger(ms) && (ms as number) >= 500 && (ms as number) <= 60_000))
    return undefined;
  const sound = soundOf(v.sound);
  if (sound === undefined) return undefined;
  const effect = effectOf(v.effect);
  if (effect === undefined) return undefined;
  if (v.transition !== undefined && !TRANSITIONS.includes(v.transition as string)) return undefined;
  return {
    template: v.template,
    content: v.content,
    duration_ms: ms as number,
    sound,
    ...(v.transition === undefined ? {} : { transition: v.transition as string }),
    ...(effect === null ? {} : { effect }),
  };
}

/** A cue's effect, null for none, undefined when malformed. */
function effectOf(v: unknown): Effect | null | undefined {
  if (v === null || v === undefined) return null;
  if (!isObject(v)) return undefined;
  const ok =
    typeof v.name === "string" &&
    /^[a-z_]{1,32}$/.test(v.name) &&
    Number.isInteger(v.hold_seconds) &&
    (v.hold_seconds as number) >= 0 &&
    (v.hold_seconds as number) <= 600 &&
    Number.isInteger(v.fade_seconds) &&
    (v.fade_seconds as number) >= 0 &&
    (v.fade_seconds as number) <= 60;
  return ok
    ? {
        name: v.name as string,
        hold_seconds: v.hold_seconds as number,
        fade_seconds: v.fade_seconds as number,
      }
    : undefined;
}

/**
 * An override of a `moments.override.*` event, or null when it is not one the contract allows:
 * a malformed override is dropped whole rather than drawn in part.
 */
export function overrideOf(v: unknown): Override | null {
  if (!isObject(v)) return null;
  const kind = KINDS.find((k) => k === v.kind);
  if (
    typeof v.id !== "string" ||
    kind === undefined ||
    !isStrings(v.zones) ||
    !Number.isInteger(v.rank) ||
    typeof v.template !== "string" ||
    !isObject(v.content) ||
    !isTime(v.starts_at) ||
    !nullable(v.ends_at, isTime) ||
    !nullable(v.regions, isStrings) ||
    !nullable(v.ttl_seconds, (x) => Number.isInteger(x) && (x as number) > 0) ||
    !nullable(v.expires_at, isTime) ||
    !nullable(v.steps, Array.isArray) ||
    !(v.on_end === undefined || v.on_end === "resume" || v.on_end === "next") ||
    !nullable(v.hero_min_share, (x) => typeof x === "number" && x >= 0 && x <= 1) ||
    !(v.keep_ticker === undefined || typeof v.keep_ticker === "boolean") ||
    !(v.covers === undefined || isStrings(v.covers))
  ) {
    return null;
  }
  const sound = soundOf(v.sound);
  const effect = effectOf(v.effect);
  const steps = Array.isArray(v.steps) ? v.steps.map(stepOf) : null;
  if (sound === undefined || effect === undefined || steps?.some((s) => s === undefined) === true)
    return null;
  const ttl = v.ttl_seconds as number | null | undefined;
  const expires =
    (v.expires_at as string | null | undefined) ??
    (typeof ttl === "number" ? new Date(Date.parse(v.starts_at) + ttl * 1000).toISOString() : null);
  return {
    id: v.id,
    kind,
    zones: v.zones,
    rank: v.rank as number,
    template: v.template,
    content: v.content,
    starts_at: v.starts_at,
    ends_at: (v.ends_at as string | null | undefined) ?? null,
    regions: (v.regions as string[] | null | undefined) ?? null,
    expires_at: expires,
    sound,
    steps: steps as Step[] | null,
    on_end: v.on_end === "next" ? "next" : "resume",
    effect,
    hero_min_share: (v.hero_min_share as number | null | undefined) ?? null,
    keep_ticker: v.keep_ticker === true,
    covers: v.covers ?? [],
    // An event carries `source`; a stored override is the parsed shape, with `source_module`.
    source_module: sourceField(v, "module"),
    source_ref: sourceField(v, "ref"),
  };
}

function sourceField(v: Json, key: "module" | "ref"): string | null {
  const own = v[`source_${key}`];
  if (typeof own === "string") return own;
  return isObject(v.source) && typeof v.source[key] === "string" ? v.source[key] : null;
}

/**
 * An announcement's ticker line whose card holds `hero` or `full` on this zone (#899): the card is
 * in no other place there. The card walks first: Moments starts it a millisecond after its line,
 * at the same rank, and the later start wins a tie. A card hidden under a higher `full` claim
 * shows nowhere, so its line stays where a kept ticker draws it.
 */
function lineOfShownCard(
  o: Override,
  placed: readonly { o: Override; role: Role; hidden: boolean }[],
): boolean {
  if (o.template !== "ticker" || o.source_ref === null) return false;
  return placed.some(
    (p) =>
      (p.role === "hero" || p.role === "full") &&
      !p.hidden &&
      p.o.template === "announcement" &&
      p.o.source_module === o.source_module &&
      p.o.source_ref === o.source_ref,
  );
}

/** When the claim ends by itself: its expiry or its planned end, whichever is first. */
export function endOf(o: Pick<Override, "expires_at" | "ends_at">): number | null {
  const ends = [o.expires_at, o.ends_at].flatMap((t) => (t === null ? [] : [Date.parse(t)]));
  return ends.length === 0 ? null : Math.min(...ends);
}

/** Whether the override claims on `zone` at `nowMs` (`zones` empty: every zone). */
export function activeOn(o: Override, zone: string, nowMs: number): boolean {
  const end = endOf(o);
  return (o.zones.length === 0 || o.zones.includes(zone)) && (end === null || nowMs < end);
}

/** Highest rank first; ties: the later start, then the override id. */
function byRank(a: Override, b: Override): number {
  if (a.rank !== b.rank) return b.rank - a.rank;
  const starts = Date.parse(b.starts_at) - Date.parse(a.starts_at);
  if (starts !== 0) return starts;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export interface Placement {
  regions: RegionView[];
  /** In walk order, as `screen.claims.changed` reports them. */
  placed: { override_id: string; role: Role }[];
  unplaced: string[];
  hidden: string[];
}

/** When a claim stops drawing: its `expires_at` or its `ends_at`, whichever comes first; null for neither. */
export function claimEndAt(o: Override): number | null {
  const ends = [o.expires_at, o.ends_at].flatMap((t) => (t === null ? [] : [Date.parse(t)]));
  return ends.length === 0 ? null : Math.min(...ends);
}

/**
 * The regions with their claims, by the contract's placement rule. `heroShare` is the hero's share
 * of the grid as a showcase would draw it (zone-claims.ts); unsaid, every claim may take the hero.
 */
export function placeClaims(
  regions: readonly RegionView[],
  overrides: readonly Override[],
  opts: { heroShare?: number } = {},
): Placement {
  const heroShare = opts.heroShare ?? Number.POSITIVE_INFINITY;
  // A role's claim is drawn once, in the first region of the role (a split region's first part).
  const regionOf = new Map<Role, number>();
  regions.forEach((r, i) => {
    if (r.role !== null && !regionOf.has(r.role)) regionOf.set(r.role, i);
  });
  const held = new Set<Role>();
  const placed: { o: Override; role: Role; hidden: boolean }[] = [];
  const unplaced: string[] = [];
  const hidden: string[] = [];
  let full = false;
  let keepTicker = false;
  for (const o of [...overrides].sort(byRank)) {
    // `hidden` without a role or a region: the role stays free for the next claim, and the
    // region draws its own widgets (the zone's ticker).
    if (lineOfShownCard(o, placed)) {
      hidden.push(o.id);
      continue;
    }
    const chain = chainOf(o).filter((r): r is Role => CLAIMABLE.has(r));
    const role = chain.find((r) => {
      if (!regionOf.has(r) || held.has(r)) return false;
      if (r === "hero" && o.hero_min_share !== null && o.hero_min_share > heroShare) return false;
      // `full` waits for every higher claim but an overlay (and the ticker it keeps running); the
      // others ignore `full` claims.
      return (
        r !== "full" || [...held].every((h) => h === "overlay" || (o.keep_ticker && h === "ticker"))
      );
    });
    if (role === undefined) {
      unplaced.push(o.id);
      continue;
    }
    held.add(role);
    const under = full && role !== "full" && !(keepTicker && role === "ticker");
    placed.push({ o, role, hidden: under });
    if (under) hidden.push(o.id);
    if (role === "full") {
      full = true;
      keepTicker = o.keep_ticker;
    }
  }
  const out = regions.map((r) => ({ ...r }));
  for (const { o, role, hidden } of placed) {
    const at = regionOf.get(role) as number;
    out[at] = { ...(out[at] as RegionView), claim: claimOf(o, role, hidden) };
  }
  // One place at a time (#787 D7): what a drawn claim covers, no other region repeats. A box tied
  // to another tournament than the claim's (its view's `tournament_id`, #1495) is no repeat.
  for (const { o, role, hidden } of placed) {
    if (hidden || o.covers.length === 0) continue;
    const own = regionOf.get(role);
    const other = (v: Record<string, unknown>) =>
      o.covers_tournament !== undefined && typeof v.tournament_id === "string" && v.tournament_id !== o.covers_tournament; // prettier-ignore
    const covered = (w: { widget: string; view: Record<string, unknown> } | undefined) =>
      w !== undefined && o.covers.includes(w.widget) && !other(w.view);
    out.forEach((r, i) => {
      if (i === own || !r.widgets.some(covered)) return;
      // Out of the turns too, as an empty one is (build.ts): every screen of the zone drops it alike.
      out[i] = {
        ...r,
        order: r.order.filter((n) => !covered(r.widgets[n])),
        widgets: r.widgets.map((w) =>
          covered(w) ? { ...w, view: { ...w.view, empty: true } } : w,
        ),
      };
    });
  }
  return {
    regions: out,
    placed: placed.map(({ o, role }) => ({ override_id: o.id, role })),
    unplaced,
    hidden,
  };
}

function claimOf(o: Override, role: Role, hidden: boolean): Claim {
  return {
    override_id: o.id,
    hidden,
    role,
    rank: o.rank,
    template: o.template,
    content: o.content,
    steps: o.steps,
    sound: o.sound,
    on_end: o.on_end,
    starts_at: o.starts_at,
    ends_at: o.ends_at,
    expires_at: o.expires_at,
    ...(o.effect === null ? {} : { effect: o.effect }),
    ...(role === "full" && o.keep_ticker ? { keep_ticker: true as const } : {}),
    ...(role === "full" && o.keep_header === true ? { keep_header: true as const } : {}),
  };
}
