/**
 * The device frames' words (#385, sheet 9 of docs/design): a lead line for everyone, then help for
 * the crew. player.ts picks the frame; these are what it says, in the screen's language (#1606),
 * read at each draw so a frame drawn after the language changed speaks the new one.
 */
import { say } from "./words.js";

export const setup = () => say("frame.setup");
export const connecting = () => ({
  kicker: say("frame.connecting.kicker"),
  title: say("frame.connecting.title"),
  lines: [say("frame.connecting.line")],
});
export const unreachable = () => ({
  title: say("frame.unreachable.title"),
  lines: [say("frame.unreachable.line"), say("frame.unreachable.help")],
});
export const refused = () => ({
  title: say("frame.refused.title"),
  lines: [say("frame.refused.line"), say("frame.refused.help")],
  foot: say("frame.refused.foot"),
});
export const archived = (event: string | null | undefined) => ({
  title: say("frame.archived.title"),
  lines: [
    event ? say("frame.archived.thanks_named", { event }) : say("frame.archived.thanks"),
    say("frame.archived.help"),
  ],
});
export const moved = () => ({ title: say("frame.moved.title") });
export const parked = () => ({
  title: say("frame.parked.title"),
  lines: [say("frame.parked.line"), say("frame.archived.help")],
});
export const noVenue = () => ({
  title: say("frame.no_venue.title"),
  lines: [say("frame.no_venue.line"), say("frame.no_venue.help")],
  foot: say("frame.retry_foot"),
});
export const tooMany = () => ({
  title: say("frame.too_many.title"),
  lines: [say("frame.too_many.line")],
  foot: say("frame.retry_foot"),
});
/** The pairing frame (#783): the code, the QR beside the words, and the typed fallback. */
export const pairing = () => ({
  kicker: say("frame.pairing.kicker"),
  title: say("frame.pairing.title"),
  lines: [say("frame.pairing.waiting"), say("frame.pairing.how")],
});
/**
 * The pairing and device cookies are `Secure`: over plain http the browser drops them, so a code
 * could be claimed but never collected (contracts/screen.md, Pairing). Say so instead.
 */
export const insecure = (address: string) => ({
  title: say("frame.insecure.title"),
  lines: [say("frame.insecure.line", { address }), say("frame.insecure.help")],
});
