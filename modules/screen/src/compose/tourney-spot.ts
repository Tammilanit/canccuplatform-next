/**
 * The evening's footage spotlit between sessions (#1089; s1-redesign decision q7): while no phase
 * of a session runs, the screens' read names the approved photo or clip of the slot, and Screen
 * plays it in the hero below a crew spotlight, its sender named in the window's head. The media
 * is drawn by the player as under the scores (tourney-footage.ts), only from the tournament's own
 * files (footageOf).
 */
import type { Override } from "./claims.js";
import type { ZoneFacts } from "./widgets.js";
import { footageOf } from "./tourney-phase.js";
import { words } from "./words.js";

/**
 * Below a crew spotlight (Moments' 70): a person's own spotlight wins the hero over the automatic
 * rotation. A class an event's order puts at 65 (the finals) wins too: the claim's fixed early
 * start loses every tie (claims.ts, byRank).
 */
export const TOURNEY_SPOT_RANK = 65;
const LOSES_TIES = new Date(0).toISOString();

export function footageSpot(facts: ZoneFacts): Override | null {
  const say = words(facts.lang);
  const shot = footageOf(facts.tourney?.footage_spotlight ?? null, say);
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
      kicker: say("tourney.spot.kicker"),
      over_text: say("tourney.spot.over"),
      heading: shot.by,
      title: shot.by,
      footage: shot.media,
      qr: null,
    },
    starts_at: LOSES_TIES,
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
    origin: null,
  };
}
