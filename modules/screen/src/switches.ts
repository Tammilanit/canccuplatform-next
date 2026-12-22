/**
 * Screen's switch for an event (`screen.enabled`, contracts/screen.md, Feature flags; #745), and
 * Moments' (`moments.enabled`) as the screens honour it. Off, Screen's pages answer "not at this
 * event", its tick and pin tick leave the event alone, and a paired screen stays paired but draws
 * nothing but the emergency; its data stays, so switching it on again finds everything as it was.
 * A flag never saved is on.
 */
import { moduleOn } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import type { Claim, Override } from "./compose/claims.js";
import type { ZoneView } from "./compose/zone-claims.js";
import type { Play } from "./moments-sound.js";
import { NO_TICKER } from "./ticker/resolve.js";
import type { TickerNow } from "./ticker/resolve.js";

export const screenOn = (ctx: TenantContext): boolean => moduleOn(ctx, "screen");

/** Moments' emergency (contracts/moments.md, Emergency): the one announcement at its own level. */
export const isEmergency = (o: Pick<Override | Claim, "template" | "content">): boolean =>
  o.template === "announcement" && o.content.level === "emergency";

/** The emergency's own cue (contracts/moments.md, Cues and sound), which its sound plays. */
const EMERGENCY_CUE = "emergency.start";

/** What of a zone's composition the switches touch: Moments' claims and sound, its own ticker. */
interface Switched {
  claims: Override[];
  play: Play | null;
  ticker: TickerNow;
}

/**
 * The zone's reads as the switches leave them. With Moments or Screen off, only the emergency of
 * Moments goes on: a hall must still be told to leave it, whichever part the organisers switched
 * off. Its sound, the emergency's cue alone, goes with it. The scene each zone was told stays, as
 * Moments keeps it while off (contracts/moments.md, Feature flags), and so do the videos a story
 * asks to keep ahead, for its run to go on once Moments is on again. With Screen off the zone's
 * own ticker goes too.
 */
export function switched<R extends Switched>(read: R, ctx: TenantContext): R {
  const screen = screenOn(ctx);
  if (screen && moduleOn(ctx, "moments")) return read;
  return {
    ...read,
    claims: read.claims.filter(isEmergency),
    play: read.play?.cue === EMERGENCY_CUE ? read.play : null,
    ticker: screen ? read.ticker : NO_TICKER,
  };
}

/**
 * A zone's view with Screen off: only the regions an emergency holds, so a paired screen shows the
 * theme's background and nothing on it, the header, the hub QR and the boxes included.
 */
export function switchedView(view: ZoneView, ctx: TenantContext): ZoneView {
  if (screenOn(ctx)) return view;
  const regions = view.regions.filter(
    (r) => r.claim !== null && !r.claim.hidden && isEmergency(r.claim),
  );
  const shown = new Set(regions.map((r) => r.claim?.override_id));
  return {
    ...view,
    regions,
    placed: view.placed.filter((p) => shown.has(p.override_id)),
    unplaced: [],
    hidden: [],
  };
}
