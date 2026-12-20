/**
 * The privacy delete's JSON part (privacy.ts): a place's JSON paths (privacy-places.ts) rewritten
 * for one person, each by what the value there is.
 */
import type { JsonPath } from "./privacy-places.js";
import { REMOVED, lower } from "./privacy-names.js";
import type { Removed } from "./privacy-names.js";

const isMap = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Who is removed, and the in-game names (lower case) that stand for them where the value is. */
export interface Whom {
  user: string;
  /** Their entrant ids in the runs: a solo side carries only these. */
  entrants: string[];
  names: Set<string>;
  removed: Removed;
}

/**
 * The same JSON with every person of `user` as the removed one, ids gone (the run, results).
 * `entrants` are the user's entrant ids in the run: a solo side (a run's match side or placement)
 * names its player but carries only entrant ids. A sheet's row of theirs loses its in-game name.
 */
export function scrub(value: unknown, user: string, entrants: string[] = []): unknown {
  if (Array.isArray(value))
    return value.map((x) => scrub(x, user, entrants)).filter((x) => x !== user);
  if (!isMap(value)) return value;
  const o = value;
  if (o.user_id === user) return { ...o, user_id: null, discord_user_id: null, name: REMOVED };
  const out = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, scrub(v, user, entrants)]));
  // A sheet's row: a solo side is named after its player, and the in-game name is theirs too.
  const person = o.person as { user_id?: unknown; name?: unknown } | null | undefined;
  if (person?.user_id === user) {
    if ("side_name" in o && o.side_name === person.name) out.side_name = REMOVED;
    if ("screen_name" in o) out.screen_name = null;
  }
  // A Result's own name is its side's: a solo player's is theirs. A solo side is its entrant, so a
  // side shown by its id alone (a scoring answer's match) is theirs too.
  const solo =
    o.team_id === null &&
    ((Array.isArray(o.people) &&
      (o.people as { user_id?: unknown }[]).some((p) => p.user_id === user)) ||
      (Array.isArray(o.entrant_ids) && o.entrant_ids.some((e) => entrants.includes(e as string))) ||
      (typeof o.side_id === "string" && entrants.includes(o.side_id)));
  if (solo && "name" in o) out.name = REMOVED;
  return out;
}

/** A string's new value; undefined takes its entry (an array's element, a map's key) out. */
type Rewrite = (s: string) => string | undefined;

const segments = (path: string) => path.match(/[a-z_]+|\[\]|\{\}|\*/g) ?? [];

function at(v: unknown, path: string[], fn: Rewrite): unknown {
  const [s, ...rest] = path;
  if (s === undefined) return typeof v === "string" ? fn(v) : v;
  if (s === "[]")
    return Array.isArray(v)
      ? v.flatMap((x) => {
          const y = at(x, rest, fn);
          return y === undefined ? [] : [y];
        })
      : v;
  if (!isMap(v)) return v;
  const entries = Object.entries(v).flatMap(([k, x]): [string, unknown][] => {
    if (s === "{}") {
      const to = fn(k);
      return to === undefined ? [] : [[to, x]];
    }
    if (s !== "*" && s !== k) return [[k, x]];
    const y = at(x, rest, fn);
    return y === undefined ? (s === "*" ? [] : [[k, null]]) : [[k, y]];
  });
  return Object.fromEntries(entries);
}

/** Each string at `path` in `value` rewritten by `fn`. */
export const rewriteAt = (value: unknown, path: string, fn: Rewrite): unknown =>
  at(value, segments(path), fn);

/** A sheet key of the person's (`p:<their id>`, `s:<a name of theirs>`) as their placeholder's. */
export function keyFor(k: string, w: Whom): string {
  if (k === `p:${w.user}`) return `p:${w.removed.id}`;
  if (k.startsWith("s:") && w.names.has(lower(k.slice(2))))
    return `s:${lower(w.removed.nameOf(k.slice(2)))}`;
  return k;
}

const gameName = (w: Whom) => (s: string) => (w.names.has(lower(s)) ? w.removed.nameOf(s) : s);
/** A sheet's links are keyed by the name in lower case. */
const nameKey = (w: Whom) => (s: string) =>
  w.names.has(lower(s)) ? lower(w.removed.nameOf(s)) : s;
const REWRITES: Record<Exclude<JsonPath["as"], "person">, (w: Whom) => Rewrite> = {
  key: (w) => (k) => keyFor(k, w),
  game_name: gameName,
  name_key: nameKey,
  user_id: (w) => (s) => (s === w.user ? undefined : s),
  // Names as signed up and entries by user id are found in SQL (privacy.ts, the presence walker).
  name: () => (s) => s,
  has_user_id: () => (s) => s,
};

/** `value` with the person taken out at every path a place names, in the place's order. */
export function scrubAt(value: unknown, paths: JsonPath[], w: Whom): unknown {
  let out = value;
  for (const p of paths) {
    if (p.as === "person") out = scrub(out, w.user, w.entrants);
    // Anywhere-else rules need what is around the value: the answers walker has its own (unname).
    else if (p.path.includes("**")) throw new Error(`no rewrite for ${p.path} as ${p.as}`);
    else out = rewriteAt(out, p.path, REWRITES[p.as](w));
  }
  return out;
}

/**
 * The person's in-game names as an answer ties them to their id: their sheet row's screen name and
 * the names a link points at them. An answer is one match's, so one game's, where a name stands for
 * one person (contracts/tournament.md, In-game names). Read before `scrub` clears the row.
 */
export function gameNamesIn(value: unknown, user: string, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const x of value) gameNamesIn(x, user, found);
  if (!isMap(value)) return found;
  const person = value.person;
  if (isMap(person) && person.user_id === user && typeof value.screen_name === "string")
    found.add(lower(value.screen_name));
  if (isMap(value.links))
    for (const [name, to] of Object.entries(value.links)) if (to === user) found.add(lower(name));
  for (const v of Object.values(value)) gameNamesIn(v, user, found);
  return found;
}

/**
 * The scrubbed answer with the person's id, keys (`p:<user id>`, `s:<their name>`), links and
 * in-game names as their placeholders, as the sheets and reads now have them. Found by id or by
 * the names that stand for them in the answer's match, never by a display name: names are not
 * unique, and a namesake or a team called the same keeps theirs (#1013).
 */
export function unname(value: unknown, w: Whom): unknown {
  const unid = (s: string) => (s === w.user ? REMOVED : keyFor(s, w).replaceAll(w.user, w.removed.id)); // prettier-ignore
  if (typeof value === "string") return unid(value);
  if (Array.isArray(value)) return value.map((x) => unname(x, w));
  if (!isMap(value)) return value;
  const out: Record<string, unknown> = Object.fromEntries(
    Object.entries(value).map(([k, v]) => [unid(k), unname(v, w)]),
  );
  if (isMap(value.links))
    out.links = Object.fromEntries(
      Object.entries(value.links)
        .filter(([, to]) => to !== w.user)
        .map(([k, to]) => [nameKey(w)(k), to]),
    );
  const theirs = (v: unknown): v is string => typeof v === "string" && w.names.has(lower(v));
  if (theirs(value.screen_name)) out.screen_name = w.removed.nameOf(value.screen_name);
  // A read's player row ({ name, place, stats }) and the AI's suggestion for a player name them
  // in-game; a team's suggestion (`dominating`) names the team.
  const player = "stats" in value || ("grounds" in value && value.kind !== "dominating");
  if (player && theirs(value.name)) out.name = w.removed.nameOf(value.name);
  return out;
}
