/**
 * The evening's footage spotlit between sessions (#1089; s1-redesign decision q7): while no phase
 * of a session runs, the screens' read names the approved photo or clip of the slot, and Screen
 * plays it in the hero over a spotlight's rank, its sender named in the window's head. The media
 * is drawn by the player as under the scores (tourney-footage.ts), only from the tournament's own
 * files (footageOf).
 */
import type { Override } from "./claims.js";
import type { ZoneFacts } from "./widgets.js";
import { footageOf } from "./tourney-phase.js";

/** A crew spotlight's rank (Moments' spotlight class): a story outranks it only in the window. */
export const TOURNEY_SPOT_RANK = 70;

export function footageSpot(facts: ZoneFacts): Override | null {
  const shot = footageOf(facts.tourney?.footage_spotlight ?? null);
  if (shot === null) return null;
  return {
    // One id for every slot's item: the claim keeps its place while the photo changes.
    id: ["tournament", "footage"].join(":"),
    kind: "takeover",
    zones: [],
    rank: TOURNEY_SPOT_RANK,
    template: "tournament",
    content: {
      kind: "footage",
      look: "footage",
      hype: "after",
      kicker: "From the hall",
      over_text: "Photos and clips from tonight's sessions",
      heading: shot.by,
      title: shot.by,
      footage: shot.media,
      qr: null,
    },
    starts_at: facts.now.toISOString(),
    ends_at: null,
    regions: ["hero"],
    expires_at: null,
    sound: null,
    steps: null,
    on_end: "resume",
    effect: null,
    hero_min_share: null,
    keep_ticker: true,
    keep_header: true,
    main_hero: true,
    source_module: "tournament",
    source_ref: "footage",
    covers: [],
  };
}
