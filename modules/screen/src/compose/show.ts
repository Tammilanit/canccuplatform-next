/**
 * The evening's stories on the screens (#950; step 7 plan, sheet 24's Evening views): the
 * tournament's read (contracts/tournament.md, The screens' read) feeds a widget each, empty while
 * the read has nothing for it, so a box's rotation skips it. They play in the pool (pool.ts), and
 * the hype curve sizes them (pool-weights.ts).
 */
import { cardOf } from "./tourney-phase.js";
import type { TourneyFeed } from "./tourney.js";

type Data = Record<string, unknown>;

/** Each story widget and the part of the read that feeds it. */
const FEEDS = {
  player_spotlight: "spotlights",
  stat_highlight: "stat_highlights",
  rivalry: "rivalry",
  climber: "climber",
  session_recap: "recap",
  best_moments: "best_moments",
} as const;

export const SHOW_TYPES = Object.keys(FEEDS) as (keyof typeof FEEDS)[];

const isShow = (type: string): type is keyof typeof FEEDS => type in FEEDS;

/** A story widget's fields, null with nothing to show, undefined for any other type. */
export function showFields(type: string, feed: TourneyFeed | null): Data | null | undefined {
  if (!isShow(type)) return undefined;
  const part = feed?.[FEEDS[type]] ?? null;
  if (part === null) return null;
  if (type !== "player_spotlight") return part;
  const cards = Array.isArray(part.cards) ? (part.cards as unknown[]) : [];
  // The evening's stories keep the tournament's English for now (#1648).
  return { ...part, cards: cards.map((c) => cardOf(c)) };
}
