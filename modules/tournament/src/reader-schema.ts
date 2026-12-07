/**
 * What the score-screen reader asks and how its answer is taken: the structured answer's schema,
 * the fixed instructions sent with the picture (the game's name only, never a player's name or
 * the session's data), and the answer checked as any outside input (numbers bounded, texts cut).
 * The model says itself when a picture is not a score screen or cannot be read, and marks the rows
 * it is unsure of, which the scoring page shows as suspicious.
 */
import type { ReadPlayer, ReadTeam, ScreenRead } from "./scoring-sheet.js";

const nullable = (type: "integer" | "string") => ({ anyOf: [{ type }, { type: "null" }] });
/** The stats a score screen commonly shows; others are left out rather than guessed at. */
export const STATS = ["kills", "deaths", "assists", "score"] as const;

export const SCREEN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["readable", "reason", "players", "teams"],
  properties: {
    readable: { type: "boolean" },
    reason: nullable("string"),
    players: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "team", "place", ...STATS, "unsure"],
        properties: {
          name: { type: "string" },
          team: nullable("string"),
          place: nullable("integer"),
          ...Object.fromEntries(STATS.map((s) => [s, nullable("integer")])),
          unsure: { type: "boolean" },
        },
      },
    },
    teams: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "score", "place"],
        properties: {
          name: { type: "string" },
          score: nullable("integer"),
          place: nullable("integer"),
        },
      },
    },
  },
};

export const screenText = (game: string) =>
  `This is a picture of the final score screen of a match of the game "${game.slice(0, 80)}".
List every player the screen shows, in the screen's order: the name exactly as shown, the team or side the screen puts them in (null when it shows none), their final place (1 for the winner; null when the screen shows no places), and the stats it shows for them as whole numbers: kills, deaths, assists and score (null for any it does not show). Set unsure to true when the picture does not make the player's name or numbers clear.
List the teams or sides the screen shows with their name as shown, their final score (null when none) and their place (null when none); none for a game without teams.
Use only what the picture shows.
If the picture is not a game's score screen, or is too blurred, dark or cut off to read, set readable to false and give the reason in one short sentence a person can act on (for example "The picture is cut off: take the whole screen."); otherwise set readable to true and reason to null.`;

const cut = (v: unknown, max: number): string =>
  typeof v === "string" ? v.trim().slice(0, max) : "";
const whole = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;

/** The model's own word that it could not read the picture: its reason, or null when it read it. */
export function unreadable(raw: unknown): string | null {
  const r = (raw ?? {}) as { readable?: unknown; reason?: unknown };
  if (r.readable !== false) return null;
  const reason = cut(r.reason, 200);
  return reason === "" ? "The picture could not be read." : reason;
}

export function screenReadOf(raw: unknown): ScreenRead {
  const r = (raw ?? {}) as { players?: unknown; teams?: unknown };
  const players: ReadPlayer[] = (Array.isArray(r.players) ? r.players : [])
    .slice(0, 64)
    .flatMap((p) => {
      const x = (p ?? {}) as Record<string, unknown>;
      const name = cut(x.name, 60);
      if (name === "") return [];
      const stats: Record<string, number> = {};
      for (const s of STATS) {
        const v = whole(x[s], -100_000, 1_000_000);
        if (v !== null) stats[s] = v;
      }
      const team = cut(x.team, 60);
      return [
        {
          name,
          team: team === "" ? null : team,
          place: whole(x.place, 1, 64),
          stats,
          unsure: x.unsure === true,
        },
      ];
    });
  const teams: ReadTeam[] = (Array.isArray(r.teams) ? r.teams : []).slice(0, 16).flatMap((t) => {
    const x = (t ?? {}) as Record<string, unknown>;
    const name = cut(x.name, 60);
    if (name === "") return [];
    return [{ name, score: whole(x.score, -100_000, 1_000_000), place: whole(x.place, 1, 16) }];
  });
  return { players, teams };
}
