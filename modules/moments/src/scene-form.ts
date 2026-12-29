/**
 * The Scenes editor's form as data (#1705): each reason of a scene is one indexed row (`c0_type`,
 * `c0_from`…), so any stored list of conditions, in any order and with a type twice, opens and
 * saves unchanged. Adding and removing a reason without a script is a round trip that draws the
 * draft again (`/scenes/draft`); nothing is saved until "Save scene".
 */
import type { Condition, Scene, SceneMotion } from "./scenes.js";

export type Raw = Record<string, string | string[] | undefined>;

export const one = (v: string | string[] | undefined): string =>
  (Array.isArray(v) ? (v[0] ?? "") : (v ?? "")).trim();
export const all = (v: string | string[] | undefined): string[] =>
  (Array.isArray(v) ? v : v === undefined ? [] : [v]).map((s) => s.trim()).filter((s) => s !== "");
export const num = (v: string | string[] | undefined): number | undefined =>
  one(v) === "" ? undefined : Number(one(v));

/** The reasons "Add another reason" offers, in its order. */
export const REASONS = ["time", "agenda", "checkins", "presence", "games", "crew"] as const;
export type Reason = (typeof REASONS)[number];

/** Only one of each but the run of show: a second "starts within" next to an "is on" is common. */
export const addable = (s: Scene): Reason[] =>
  REASONS.filter((r) => r === "agenda" || !s.when.some((c) => c.type === r));

/** A new reason as it first opens: a value that saves, for the organiser to change. */
export function freshReason(type: Reason, kinds: readonly string[]): Condition {
  switch (type) {
    case "time":
      return { type, from: "18:00", to: "23:00" };
    case "agenda":
      return { type, kinds: kinds.slice(0, 1) };
    case "checkins":
      return { type, over: 20 };
    case "presence":
      return { type, over: 50 };
    case "games":
      return { type };
    case "crew":
      return { type, minutes: 30 };
  }
}

/** What was ticked, in the stored order first: re-saving never reorders a list. */
export function keepOrder(picked: readonly string[], before: readonly string[]): string[] {
  const set = new Set(picked);
  const kept = before.filter((x) => set.has(x));
  return [...kept, ...picked.filter((x) => !kept.includes(x))].filter(
    (x, i, a) => a.indexOf(x) === i,
  );
}

function reasonOf(f: Raw, i: number, before: Condition | undefined): Condition | null {
  const p = (k: string) => f[`c${String(i)}_${k}`];
  const type = one(p("type"));
  switch (type) {
    case "time":
      return { type, from: one(p("from")), to: one(p("to")) };
    case "agenda": {
      const within = num(p("within"));
      const old = before?.type === "agenda" ? before.kinds : [];
      return {
        type,
        kinds: keepOrder(all(p("kinds")), old),
        ...(one(p("mode")) === "within" ? { starts_within_minutes: within ?? Number.NaN } : {}),
      };
    }
    case "checkins":
      return { type, over: num(p("over")) ?? Number.NaN };
    case "presence": {
      const over = num(p("over"));
      const under = num(p("under"));
      return {
        type,
        ...(over === undefined ? {} : { over }),
        ...(under === undefined ? {} : { under }),
      };
    }
    case "games":
      return { type };
    case "crew":
      return { type, minutes: num(p("minutes")) ?? Number.NaN };
    default:
      return null;
  }
}

/**
 * A colour field sends lowercase, so a colour the API stored in capitals keeps its spelling when
 * it is the same: an untouched save then sends the scene as it was (#1717).
 */
function colour(f: Raw, k: "primary" | "accent", before: Scene): Record<string, string> {
  if (one(f[`palette_${k}_on`]) !== "yes") return {};
  const sent = one(f[`palette_${k}`]);
  const stored = before.then.palette?.[k];
  return {
    [k]: stored !== undefined && stored.toLowerCase() === sent.toLowerCase() ? stored : sent,
  };
}

/**
 * The scene the editor's form describes; the API checks it. `zones` are the zones a layout may be
 * picked for: the event's and any a stored layout still names.
 */
export function sceneFromForm(f: Raw, before: Scene, zones: readonly string[]): Scene {
  const count = Number(one(f.reasons));
  const when: Condition[] = [];
  for (let i = 0; i < (Number.isInteger(count) ? Math.min(count, 20) : 0); i++) {
    const c = reasonOf(f, i, before.when[i]);
    if (c !== null) when.push(c);
  }
  const layouts: Record<string, string> = {};
  for (const z of zones) if (one(f[`layout_${z}`]) !== "") layouts[z] = one(f[`layout_${z}`]);
  const sound = one(f.sound);
  const palette = { ...colour(f, "primary", before), ...colour(f, "accent", before) };
  return {
    key: before.key,
    name: one(f.name),
    preset: before.preset,
    zones: one(f.zone_mode) === "some" ? keepOrder(all(f.zone), before.zones) : [],
    when,
    then: {
      motion: one(f.motion) === "" ? null : (one(f.motion) as SceneMotion),
      layouts,
      stage_mood:
        one(f.stage_mood) === "" ? null : (one(f.stage_mood) as Scene["then"]["stage_mood"]),
      palette: Object.keys(palette).length === 0 ? null : palette,
      sound: sound === "" ? null : sound === "on",
      quiet: one(f.quiet) === "yes",
      hero_off: keepOrder(all(f.hero_off), before.then.hero_off),
    },
    hold_minutes: num(f.hold_minutes) ?? 0,
    blend_seconds: num(f.blend_seconds) ?? 0,
  };
}

/** What the form's round trip asks: a reason added or one removed, or nothing. */
export function draftStep(f: Raw, s: Scene, kinds: readonly string[]): Scene {
  const drop = num(f.drop);
  if (drop !== undefined && Number.isInteger(drop))
    return { ...s, when: s.when.filter((_, i) => i !== drop) };
  const add = REASONS.find((r) => r === one(f.add));
  if (add !== undefined && addable(s).includes(add))
    return { ...s, when: [...s.when, freshReason(add, kinds)] };
  return s;
}

const whole = (n: number | undefined, lo: number, hi: number): boolean =>
  n === undefined || (Number.isInteger(n) && n >= lo && n <= hi);

/** Why the form cannot be saved, in the organiser's words; the API checks the rest. */
export function formProblem(s: Scene): string | null {
  if (s.name === "") return "Give the scene a name.";
  if (!whole(s.hold_minutes, 0, 240)) return "Hold for 0 to 240 minutes.";
  if (!whole(s.blend_seconds, 0, 600)) return "Blend over 0 to 600 seconds.";
  for (const c of s.when) {
    if (c.type === "agenda" && !whole(c.starts_within_minutes, 1, 720))
      return "“Starts within” is 1 to 720 minutes.";
    if (c.type === "checkins" && !whole(c.over, 0, 100_000))
      return "Set how many check-ins an hour.";
    if (c.type === "presence" && !(whole(c.over, 0, 1_000_000) && whole(c.under, 0, 1_000_000)))
      return "People online is a whole number.";
    if (c.type === "crew" && !whole(c.minutes, 1, 720))
      return "The crew button holds for 1 to 720 minutes.";
    if (c.type === "agenda" && c.kinds.length === 0)
      return "Pick at least one kind for the run of show, or remove that reason.";
    if (c.type === "time" && (c.from === "" || c.to === ""))
      return "Set both times of the time of day.";
    if (c.type === "presence" && c.over === undefined && c.under === undefined)
      return "Set how many people online, over or under.";
  }
  return null;
}

/** A new scene before its first save: no reasons, so it holds whenever nothing above it does. */
export const blankScene = (): Scene => ({
  key: "",
  name: "New scene",
  preset: null,
  zones: [],
  when: [],
  then: {
    motion: null,
    layouts: {},
    stage_mood: null,
    palette: null,
    sound: null,
    quiet: false,
    hero_off: [],
  },
  hold_minutes: 0,
  blend_seconds: 0,
});

const KEY = /^[a-z][a-z0-9_-]{1,31}$/;

/** A key no scene has, from the name where it makes one ("late-peak"), then `-2`, `-3`… */
export function freeKey(scenes: readonly Scene[], name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  const base = KEY.test(slug) ? slug : "scene";
  const taken = (k: string) => scenes.some((s) => s.key === k);
  if (!taken(base)) return base;
  for (let n = 2; ; n++) if (!taken(`${base}-${String(n)}`)) return `${base}-${String(n)}`;
}

/**
 * Where a new scene goes: just above the first that always holds, so it is reachable and still
 * yields to the scenes above; at the end when every scene has a reason.
 */
export function insertAt(scenes: readonly Scene[]): number {
  const always = scenes.findIndex((s) => s.when.length === 0);
  return always < 0 ? scenes.length : always;
}
