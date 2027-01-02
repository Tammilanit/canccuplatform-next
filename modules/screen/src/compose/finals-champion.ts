/**
 * The Finals champions on the whole screen (#1724; contracts/screen.md, Finals cards; the drawing
 * champions.jpg): Moments' `finals_champion` claim names the season, and Screen fills it from its
 * own read at each compose, as the news cards are (finals-card.ts): the team, "Champions of" the
 * season, and its players. Only while true: the season the read has, finished, with champions.
 */
import type { FinalsRead } from "./finals.js";
import { team } from "./finals.js";
import { teamName } from "./finals-view.js";
import type { Say } from "./words.js";

type View = Record<string, unknown>;

export function finalsChampion(
  read: FinalsRead | null | undefined,
  content: View,
  say: Say,
): View | null {
  if (read == null || read.season.id !== content.season || read.season.state !== "finished")
    return null;
  const champ = read.champions;
  if (champ === null) return null;
  return {
    kicker: say("finals.kicker"),
    team: teamName(team(read, champ.id, "through", false, undefined, champ.name), say),
    sub: say("finals.champion.of", { season: read.season.name }),
    players: champ.players.map((name) => ({ name })),
  };
}
