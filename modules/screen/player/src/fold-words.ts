/**
 * What a full list writes on the row its folded rows become (fit-engine.ts, agenda-fit.ts,
 * rows-fit.ts), in the screen's language (#1606): written by the player, never by a template.
 */
import { say } from "./words.js";

/** "+4 more". */
export const moreRows = (n: number): string => say("list.more", { n });
/** "+4 more on Saturday": every folded row is on the one day a heading named. */
export const moreOnDay = (more: string, day: string): string => say("list.more_on", { more, day });
/** The row of the games the server never names, as the default template draws it. */
export const otherGames = (): string => say("games.other");
/** Playing now's folded row: "+3 more games". */
export const moreGames = (n: number): string => say("games.more", { n });
/** "12 playing", from the row's count as drawn. */
export const playingCount = (count: string): string => say("games.playing_count", { n: count });
