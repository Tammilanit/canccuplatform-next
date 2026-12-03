/**
 * Roster snapshots (design section 5, steps 4 and 7): who was in the lobby at "take the roster",
 * and in the team rooms (the lobby in solo) at Lock, from the bot's answer or marked by hand.
 * Each row is an entrant `present` or `missing`, or someone in the room who did not sign up,
 * `possible`: never signed up by this (#128 decides at scoring).
 */
import type { Work } from "./act.js";
import { invalid } from "./errors.js";
import { LOBBY, teamRoom } from "./discord.js";
import { newId, personOf } from "./store.js";
import type { Person, Run } from "./types.js";
import type { Body } from "./validate.js";

export interface RosterRow {
  entrant_id: string | null;
  person: Person;
  status: "present" | "missing" | "possible";
  room_key: string | null;
  dwell_seconds: number | null;
}

interface Seen {
  person: Person;
  room_key: string;
  dwell_seconds: number | null;
}

function rowsFrom(r: Run, seen: Seen[]): RosterRow[] {
  const matchOf = (e: Person) =>
    seen.find(
      (s) =>
        (e.user_id !== null && s.person.user_id === e.user_id) ||
        (e.discord_user_id !== null && s.person.discord_user_id === e.discord_user_id),
    );
  const rows: RosterRow[] = r.entrants.map((e) => {
    const s = matchOf(e);
    return {
      entrant_id: e.id,
      person: personOf(e),
      status: s ? "present" : "missing",
      room_key: s?.room_key ?? null,
      dwell_seconds: s?.dwell_seconds ?? null,
    };
  });
  for (const s of seen) {
    if (r.entrants.some((e) => matchOf(e) === s)) continue;
    rows.push({
      entrant_id: null,
      person: s.person,
      status: "possible",
      room_key: s.room_key,
      dwell_seconds: s.dwell_seconds,
    });
  }
  return rows;
}

export async function saveRoster(
  w: Work,
  kind: "lobby" | "lock",
  source: "bot" | "manual",
  rows: RosterRow[],
  at: Date,
): Promise<void> {
  const id = newId("rs");
  await w.c.query(
    `INSERT INTO matches_rosters (run_id, id, kind, source, captured_at, rows) VALUES ($1, $2, $3, $4, $5, $6)`,
    [w.r.run.id, id, kind, source, at, JSON.stringify(rows)],
  );
  // Presence data: a system event for the owner's scoring, never one the screens show.
  w.send("matches.run.roster_captured", (after) => ({
    run_id: after.run.id,
    revision: after.run.revision,
    roster: { id, kind, source, captured_at: at.toISOString(), rows },
  }));
}

/** The bot's `bot.voice_roster.captured` channels as roster rows. */
export function rowsFromBot(r: Run, channels: unknown): RosterRow[] {
  const seen: Seen[] = [];
  for (const ch of Array.isArray(channels) ? (channels as Body[]) : []) {
    const room =
      r.rooms.find((x) => x.channel_id === ch.channel_id)?.room_key ??
      (typeof ch.team_id === "string" ? teamRoom(ch.team_id) : LOBBY);
    for (const m of Array.isArray(ch.members) ? (ch.members as Body[]) : []) {
      if (typeof m.name !== "string") continue;
      seen.push({
        person: {
          user_id: typeof m.user_id === "string" ? m.user_id : null,
          discord_user_id: typeof m.discord_user_id === "string" ? m.discord_user_id : null,
          name: m.name,
        },
        room_key: room,
        dwell_seconds: typeof m.dwell_seconds === "number" ? m.dwell_seconds : null,
      });
    }
  }
  return rowsFrom(r, seen);
}

/** The manual path (E3): the crew marks who is here, and names anyone else in the room. */
export function rowsByHand(r: Run, b: Body): RosterRow[] {
  const present = b.present;
  const possible = b.possible ?? [];
  if (!Array.isArray(present) || !present.every((x) => typeof x === "string")) {
    throw invalid("present", "must be a list of entrant ids");
  }
  if (
    !Array.isArray(possible) ||
    !possible.every((x) => typeof x === "string" && x.trim() !== "" && x.length <= 100)
  ) {
    throw invalid("possible", "must be a list of names");
  }
  for (const id of present) {
    if (!r.entrants.some((e) => e.id === id)) throw invalid("present", `${id} is not in this run`);
  }
  const seen: Seen[] = r.entrants
    .filter((e) => present.includes(e.id))
    .map((e) => ({ person: personOf(e), room_key: LOBBY, dwell_seconds: null }));
  const rows = rowsFrom(r, seen).map((x) => ({ ...x, room_key: null }));
  for (const name of possible as string[]) {
    rows.push({
      entrant_id: null,
      person: { user_id: null, discord_user_id: null, name: name.trim() },
      status: "possible",
      room_key: null,
      dwell_seconds: null,
    });
  }
  return rows;
}
