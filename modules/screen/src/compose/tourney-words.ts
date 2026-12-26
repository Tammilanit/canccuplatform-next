/**
 * The tournament screens' shared words in the event's language (#1606): a place, the session's
 * format, a time with its weekday and the points rule. Out of tourney-window.ts for the file-size
 * rule; the window, the reveal and the boxes all say them.
 */
import type { Language } from "@lanstage/kit/i18n";
import type { ZoneFacts } from "./widgets.js";
import { textOf } from "./widgets.js";
import { weekday, words } from "./words.js";
import type { Say, ScreenKey } from "./words.js";

type Data = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);

/** A place: "21st", "12th", "103rd". */
export const place = (n: number) => placeIn(n, "en");

/** A place in `lang`: Finnish writes an ordinal with a dot, "21.". */
export const placeIn = (n: number, lang: Language) => {
  if (lang === "fi") return `${String(n)}.`;
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${String(n)}${tail}`;
};

/** "Solo heat" or "2v2 bracket": the session's format in two words. */
export function formatOf(session: Data, say: Say = words()): string {
  const size = num(session.team_size) ?? 1;
  const bracket = session.template === "single_elimination" || session.template === "double_elimination"; // prettier-ignore
  if (size === 1) return say(bracket ? "tourney.format.solo_bracket" : "tourney.format.solo_heat");
  const kind = bracket ? "bracket" : session.template === "heat" ? "heat" : "match";
  return say(`tourney.format.${kind}`, { size });
}

// One day formatter per time zone: building one costs far more than using it (words.ts).
const days = new Map<string, Intl.DateTimeFormat>();

/** A time of day, with its weekday when it is not today (next up's "Sat 13:00"). */
export function whenText(iso: string, facts: ZoneFacts): string {
  let format = days.get(facts.timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone: facts.timeZone });
    days.set(facts.timeZone, format);
  }
  const time = textOf(iso, facts) ?? "";
  if (format.format(new Date(iso)) === format.format(facts.now)) return time;
  return `${weekday(Date.parse(iso), facts.timeZone, facts.lang)} ${time}`;
}

/** "cup points: 1st 3 · 2nd 2 · took part 1". */
export function pointsText(v: unknown, sign = "", say: Say = words()): string | null {
  const p: Data = typeof v === "object" && v !== null ? (v as Data) : {};
  const ranks = Array.isArray(p.ranks) ? (p.ranks as unknown[]).filter((x): x is number => typeof x === "number") : []; // prettier-ignore
  if (ranks.length === 0) return null;
  const rest = num(p.rest);
  const shown = ranks.slice(0, 3).map((r, i) => `${placeIn(i + 1, say.lang)} ${sign}${String(r)}`);
  const took = rest === null || rest === 0 ? [] : [say("tourney.took_part_points", { points: `${sign}${String(rest)}` })]; // prettier-ignore
  return [...shown, ...took].join(" · ");
}

/**
 * A player's cup standing in the screen's language, "3rd · 13 pts" (`key` the heat page's "cup
 * 3rd · 13 pts"), from the read's `standing_rank` and `standing_points`; else the read's own text.
 */
export function standingText(
  p: Data,
  say: Say,
  key: ScreenKey = "tourney.standing",
): string | null {
  const [rank, points] = [num(p.standing_rank), num(p.standing_points)];
  if (rank === null || points === null) return typeof p.standing === "string" ? p.standing : null;
  return say(key, { place: placeIn(rank, say.lang), n: points });
}

/**
 * A bracket spot's name in the screen's language from the read's parts (#1606): its bracket
 * (`single`, `upper`, `lower`, `third`, `final`, or a heat's `heat`) and its place in it ("final", "semi-final", a
 * round number, or the final's "second"); null without them, so the read's English stands.
 */
export function stageName(side: unknown, place: unknown, say: Say): string | null {
  if (side === "heat") return say("tourney.stage.heat");
  if (side === "third") return say("tourney.stage.third");
  if (side === "final") return say(place === "second" ? "tourney.stage.second_final" : "tourney.stage.grand_final"); // prettier-ignore
  if (side !== "single" && side !== "upper" && side !== "lower") return null;
  if (typeof place === "number") return side === "single" ? say("tourney.round", { n: place }) : say(`tourney.stage.${side}`, { n: place }); // prettier-ignore
  if (place === "final") return say(side === "single" ? "tourney.stage.final" : `tourney.stage.${side}_final`); // prettier-ignore
  // A lower bracket has no semi-final: its rounds pair winners with the upper's losers.
  if (place === "semi-final" && side !== "lower") return say(side === "single" ? "tourney.stage.semi" : "tourney.stage.upper_semi"); // prettier-ignore
  return null;
}

/** Where a winner goes on, after the reveal's "→": "the final", "upper semi-final"; null without parts. */
export function onwardName(side: unknown, place: unknown, say: Say): string | null {
  if ((side === "single" || side === "final") && place === "final") return say("tourney.stage.to_final"); // prettier-ignore
  if (side === "single" && place === "semi-final") return say("tourney.stage.to_semi");
  const name = stageName(side, place, say);
  return name === null ? null : `${name.charAt(0).toLowerCase()}${name.slice(1)}`;
}

/** A match's round and number from the read's parts, "Ottelu 2"; null round without the parts. */
export function spotOf(m: Data, say: Say): { round: string | null; match: string | null } {
  const round = stageName(m.round_side, m.round_place, say);
  const n = num(m.match_number);
  return { round, match: round === null || n === null ? null : say("tourney.match", { n }) };
}

/** A bracket match's name, "Upper semi-final · Match 2", from its parts; else the read's `label`. */
export function matchName(m: Data, say: Say): unknown {
  const { round, match } = spotOf(m, say);
  return round === null ? m.label : match === null ? round : `${round} · ${match}`;
}
