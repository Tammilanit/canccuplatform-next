/**
 * The game master's decisions from a request body (contracts/tournament.md, Scoring): each field
 * given replaces that part of the saved sheet, so one tap sends only what it changes. Every id
 * must be the match's own (a side, a row key of this sheet's kind), so a sheet never names a side
 * of another match.
 */
import { invalid } from "./errors.js";
import type { AwardGiven, Decisions, RowDecision, SheetKind } from "./scoring-sheet.js";
import type { Body } from "./validate.js";

const STATUSES = new Set(["played", "no_show", "skip"]);
const KEY = /^[eps]:.{1,120}$/;

const object = (v: unknown, field: string): Body => {
  if (typeof v !== "object" || v === null || Array.isArray(v))
    throw invalid(field, "must be an object");
  return v as Body;
};

const text = (v: unknown, field: string, min: number, max: number): string => {
  if (typeof v !== "string" || v.trim().length < min || v.length > max)
    throw invalid(field, `must be text of ${String(min)} to ${String(max)} characters`);
  return v.trim();
};

function sideList(v: unknown, field: string, sides: Set<string>, walkIns: boolean): string[] {
  if (!Array.isArray(v) || v.length > 64) throw invalid(field, "must be a list of sides");
  const out = v.map((x) => {
    if (typeof x !== "string" || !(sides.has(x) || (walkIns && x.startsWith("p:"))))
      throw invalid(field, "names a side that is not in this match");
    return x;
  });
  if (new Set(out).size !== out.length) throw invalid(field, "must not repeat a side");
  return out;
}

function rowsOf(v: unknown, sides: Set<string>): Record<string, RowDecision> {
  const b = object(v, "rows");
  if (Object.keys(b).length > 200) throw invalid("rows", "has too many rows");
  const out: Record<string, RowDecision> = {};
  for (const [key, raw] of Object.entries(b)) {
    if (!KEY.test(key)) throw invalid("rows", `${key} is not a row of this sheet`);
    const d = object(raw, `rows.${key}`);
    const r: RowDecision = {};
    if (d.status !== undefined) {
      if (typeof d.status !== "string" || !STATUSES.has(d.status))
        throw invalid(`rows.${key}.status`, "must be played, no_show or skip");
      r.status = d.status as RowDecision["status"] & string;
    }
    if (d.side_id !== undefined && d.side_id !== null) {
      if (typeof d.side_id !== "string" || !sides.has(d.side_id))
        throw invalid(`rows.${key}.side_id`, "names a side that is not in this match");
      r.side_id = d.side_id;
    }
    out[key] = r;
  }
  return out;
}

function linksOf(v: unknown): Record<string, string | null> {
  const b = object(v, "links");
  if (Object.keys(b).length > 64) throw invalid("links", "has too many names");
  const out: Record<string, string | null> = {};
  for (const [name, user] of Object.entries(b)) {
    if (name.trim() === "" || name.length > 60 || name !== name.trim().toLowerCase())
      throw invalid("links", "names a screenshot name in lower case");
    if (user !== null && (typeof user !== "string" || user === "" || user.length > 100))
      throw invalid(`links.${name}`, "must be a user id or null");
    out[name] = user;
  }
  return out;
}

/** `saved`: the sheet's awards so far, whose reasons may predate the cap (#1208). */
function awardsOf(v: unknown, saved: AwardGiven[]): AwardGiven[] {
  if (!Array.isArray(v) || v.length > 64) throw invalid("awards", "must be a list of awards");
  return v.map((raw, i) => {
    const a = object(raw, `awards[${String(i)}]`);
    if (typeof a.key !== "string" || !KEY.test(a.key))
      throw invalid(`awards[${String(i)}].key`, "must be a row of this sheet");
    const points = a.points;
    if (typeof points !== "number" || !Number.isInteger(points) || points < -100 || points > 100)
      throw invalid(`awards[${String(i)}].points`, "must be a whole number from -100 to 100");
    const id = a.award_id ?? null;
    if (id !== null && (typeof id !== "string" || id.length > 100))
      throw invalid(`awards[${String(i)}].award_id`, "must be an award type id or null");
    // The reveal's awards frame draws the reason on one line; 80 is the scoring page's maxlength.
    // A reason saved before the cap on the same row stays as it is: the page sends the whole list
    // back on every award tap, and the crew would be locked out of that match's awards (#1253).
    const kept = saved.some((x) => x.key === a.key && x.reason === a.reason);
    const reason =
      a.reason === undefined || a.reason === null
        ? ""
        : kept
          ? (a.reason as string)
          : text(a.reason, `awards[${String(i)}].reason`, 0, 80);
    return {
      key: a.key,
      award_id: id,
      name: text(a.name, `awards[${String(i)}].name`, 1, 40),
      points,
      reason,
    };
  });
}

/** `saved` with the body's fields in place of its own; `links` merge, a null removes one. */
export function decisionsFrom(
  b: Body,
  saved: Decisions,
  o: { kind: SheetKind; sides: string[] },
): Decisions {
  const sides = new Set(o.sides);
  const next: Decisions = structuredClone(saved);
  if (b.placed !== undefined) next.placed = sideList(b.placed, "placed", sides, true);
  if (b.games !== undefined) {
    if (!Array.isArray(b.games) || b.games.length > 15)
      throw invalid("games", "must be a list of at most 15 games");
    next.games = b.games.map((g, i) => {
      const order = sideList(g, `games[${String(i)}]`, sides, false);
      // A series game is a winner and a loser; a solo round lists who played it.
      if (o.kind === "series" ? order.length !== 2 : order.length === 0)
        throw invalid(`games[${String(i)}]`, "must list the game's sides, the winner first");
      return order;
    });
  }
  if (b.rows !== undefined) next.rows = { ...next.rows, ...rowsOf(b.rows, sides) };
  if (b.links !== undefined) {
    const given = linksOf(b.links);
    const merged = { ...next.links, ...given };
    next.links = Object.fromEntries(
      Object.entries(merged).filter((e): e is [string, string] => e[1] !== null),
    );
  }
  if (b.awards !== undefined) next.awards = awardsOf(b.awards, saved.awards);
  if (b.lead_screen !== undefined) {
    if (b.lead_screen !== null && typeof b.lead_screen !== "string")
      throw invalid("lead_screen", "must be a screenshot id or null");
    next.lead_screen = b.lead_screen;
  }
  return next;
}
