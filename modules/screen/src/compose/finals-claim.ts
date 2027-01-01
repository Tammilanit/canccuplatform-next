/**
 * Moments' Finals cards (#1723; contracts/screen.md, Finals cards): a `finals_card` claim names
 * the news, and Screen fills it at each compose from its read, as the crew spotlight's Screen
 * choices are filled (spotlight-claim.ts). A card that is no longer true (Finals off, another
 * season, an undone result) is not drawn at all, and the small box steps aside while it is, so
 * the hall sees the news in one place (the arbiter's one place rule).
 */
import type { Override } from "./claims.js";
import { finalsCard } from "./finals-card.js";
import type { ZoneFacts } from "./widgets.js";
import { words } from "./words.js";

export function finalsClaim(o: Override, facts: ZoneFacts): Override | null {
  if (o.template !== "finals_card") return o;
  const view = finalsCard(facts.finalsRead, o.content, words(facts.lang));
  if (view === null) return null;
  const covers = o.covers.includes("finals") ? o.covers : [...o.covers, "finals"];
  return { ...o, covers, content: { ...o.content, ...view } };
}
