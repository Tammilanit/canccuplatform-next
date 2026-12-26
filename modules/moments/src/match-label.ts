/**
 * A called match's spot in the event's language (#1606), from the parts the tournament sends
 * beside its English `label` (contracts/events.md, `tournament.match.called`): its bracket
 * (`single`, `upper`, `lower`, `third`, `final`, or a heat's `heat`), its place in it ("final", "semi-final", a round
 * number, or the final's "second") and its number in its round. The same words as Screen's
 * tournament window (modules/screen/src/compose/tourney-words.ts, `matchName`).
 */
import type { Language } from "@lanstage/kit/i18n";
import { words } from "./i18n/catalog.js";
import type { TextKey } from "./i18n/catalog.js";

type Data = Record<string, unknown>;
type Say = ReturnType<typeof words>;

function stage(side: unknown, place: unknown, say: Say): string | null {
  if (side === "heat") return say("match.stage.heat");
  if (side === "third") return say("match.stage.third");
  if (side === "final") return say(place === "second" ? "match.stage.second_final" : "match.stage.grand_final"); // prettier-ignore
  if (side !== "single" && side !== "upper" && side !== "lower") return null;
  if (typeof place === "number") return say(side === "single" ? "match.stage.round" : `match.stage.${side}`, { n: place }); // prettier-ignore
  if (place === "final") return say(side === "single" ? "match.stage.final" : (`match.stage.${side}_final` as TextKey)); // prettier-ignore
  // A lower bracket has no semi-final: its rounds pair winners with the upper's losers.
  if (place === "semi-final" && side !== "lower") return say(side === "single" ? "match.stage.semi" : "match.stage.upper_semi"); // prettier-ignore
  return null;
}

/** "Yläkaavion välierä · Ottelu 2"; null without the parts, so the match's own label stands. */
export function matchLabel(match: Data, lang: Language): string | null {
  const say = words(lang);
  const round = stage(match.round_side, match.round_place, say);
  const n = match.match_number;
  if (round === null) return null;
  return typeof n === "number" ? `${round} · ${say("match.number", { n })}` : round;
}

/** The parts `matchLabel` reads, kept as a hidden fact for a story's fill; null without them. */
export function labelParts(match: Data): string | null {
  if (matchLabel(match, "en") === null) return null;
  const { round_side, round_place, match_number } = match;
  return JSON.stringify({ round_side, round_place, match_number });
}
