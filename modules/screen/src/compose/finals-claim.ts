/**
 * Moments' Finals cards (#1723; contracts/screen.md, Finals cards): a `finals_card` claim names
 * the news, and Screen fills it at each compose from its read, as the crew spotlight's Screen
 * choices are filled (spotlight-claim.ts). A card that is no longer true (Finals off, another
 * season, an undone result) is not drawn at all, and the small box steps aside while it is, so
 * the hall sees the news in one place (the arbiter's one place rule). The champions' claim
 * (`finals_champion`, #1724) is filled the same way and plays the tournament's champion's effects
 * over its whole hold; Moments sends the bar of the hold (`drain`) on each zone's own clock.
 */
import { CHAMPION_FX } from "./arc.js";
import type { Override } from "./claims.js";
import { finalsCard } from "./finals-card.js";
import { finalsChampion } from "./finals-champion.js";
import type { ZoneFacts } from "./widgets.js";
import { words } from "./words.js";

export function finalsClaim(o: Override, facts: ZoneFacts): Override | null {
  if (o.template !== "finals_card" && o.template !== "finals_champion") return o;
  const say = words(facts.lang);
  const champion = o.template === "finals_champion";
  const view = champion
    ? finalsChampion(facts.finalsRead, o.content, say)
    : finalsCard(facts.finalsRead, o.content, say);
  if (view === null) return null;
  const covers = o.covers.includes("finals") ? o.covers : [...o.covers, "finals"];
  const fx = champion ? { fx: { kinds: CHAMPION_FX, from: o.starts_at } } : {};
  return { ...o, covers, content: { ...o.content, ...view, ...fx } };
}
