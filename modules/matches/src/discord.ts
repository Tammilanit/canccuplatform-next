/**
 * The Discord work as events (contracts/matches.md, The Discord work): what a button needs of
 * the bot goes out as a `matches.run.*_requested` event, and the bot's answers come back on its
 * stream with `ref` = {module: "matches", id: <request id>}. Nothing waits for an answer: a step
 * is taken when it is pressed, so a down bot leaves the manual path open (E3).
 */
import type { Work } from "./act.js";
import { conflict } from "./errors.js";
import { eventWords } from "./i18n/catalog.js";
import { newId, personOf, sideMembers } from "./store.js";
import type { Person, RequestKind, Run } from "./types.js";

const TYPES: Record<RequestKind, string> = {
  rooms: "matches.run.rooms_requested",
  moves: "matches.run.moves_requested",
  roster: "matches.run.roster_requested",
  messages: "matches.run.messages_requested",
  release: "matches.run.rooms_released",
};

export const LOBBY = "lobby";
export const teamRoom = (team: string) => `team:${team}`;

/** Stores a request and sends it; `retry` sends a stored one again ("ask the bot again"). */
export async function request(
  w: Work,
  kind: RequestKind,
  payload: Record<string, unknown>,
  matchId: string | null = null,
  retry?: string,
): Promise<string> {
  const id = retry ?? newId("rq");
  if (retry === undefined) {
    await w.c.query(
      `INSERT INTO matches_requests (run_id, id, kind, match_id, payload, state, sent_at)
       VALUES ($1, $2, $3, $4, $5, 'sent', $6)`,
      [w.r.run.id, id, kind, matchId, JSON.stringify(payload), w.now],
    );
  } else {
    await w.c.query(
      `UPDATE matches_requests SET state = 'sent', sent_at = $2, answered_at = NULL, answer = NULL
       WHERE id = $1`,
      [id, w.now],
    );
  }
  w.send(TYPES[kind], (after) => ({
    run_id: after.run.id,
    revision: after.run.revision,
    request_id: id,
    match_id: matchId,
    ...payload,
  }));
  return id;
}

const roomOf = (r: Run, key: string) => r.rooms.find((x) => x.room_key === key) ?? null;

/** A room the bot is still making: asking again would make a second one that is never released. */
const asked = (r: Run, key: string) =>
  r.requests.some(
    (q) =>
      q.kind === "rooms" &&
      q.state === "sent" &&
      Array.isArray(q.payload.rooms) &&
      (q.payload.rooms as { room_key?: unknown }[]).some((x) => x.room_key === key),
  );

/** Neither made nor being made. */
const roomless = (r: Run, key: string) => roomOf(r, key) === null && !asked(r, key);

/** Where a move goes: the room's key, and its channel once the bot has made it. */
const target = (r: Run, key: string) => ({
  room_key: key,
  channel_id: roomOf(r, key)?.channel_id ?? null,
});

/**
 * The run's lobby (the tournament opens it at about T−15, or the crew any time), named in the
 * event's language (`language`, read only when the room is to be made); one already open or being
 * made keeps its name.
 */
export async function openLobby(w: Work, language?: () => Promise<unknown>): Promise<void> {
  if (w.r.run.state === "cancelled") throw conflict("run_cancelled", "The run was cancelled.");
  if (w.r.run.state === "done") throw conflict("run_settled", "The run's score is ready.");
  if (!roomless(w.r, LOBBY)) return;
  const say = await eventWords(language);
  await request(w, "rooms", {
    rooms: [
      { room_key: LOBBY, name: say("lobby.name", { game: w.r.run.game_name }), team_id: null },
    ],
  });
}

/** Move to lobby: the signed-up people who are in voice; nobody else is messaged. */
export async function moveToLobby(w: Work): Promise<void> {
  await request(w, "moves", {
    urgent: false,
    moves: w.r.entrants.map((e) => ({ person: personOf(e), to: target(w.r, LOBBY) })),
  });
}

/**
 * Announce: each team's room (made where missing), then its players moved into it; the bot
 * sends an urgent DM with the team and room to whoever is not in voice (design section 5).
 */
export async function announceTeams(
  w: Work,
  teams: string[],
  matchId: string | null,
): Promise<void> {
  const missing = w.r.teams.filter((t) => teams.includes(t.id) && roomless(w.r, teamRoom(t.id)));
  if (missing.length > 0) {
    await request(
      w,
      "rooms",
      { rooms: missing.map((t) => ({ room_key: teamRoom(t.id), name: t.name, team_id: t.id })) },
      matchId,
    );
  }
  const moves: { person: Person; team: string; to: ReturnType<typeof target> }[] = [];
  for (const id of teams) {
    const team = w.r.teams.find((t) => t.id === id);
    for (const e of sideMembers(w.r, id)) {
      moves.push({
        person: personOf(e),
        team: team?.name ?? e.name,
        to: target(w.r, team ? teamRoom(id) : LOBBY),
      });
    }
  }
  await request(w, "moves", { urgent: true, moves }, matchId);
}

/** A roster snapshot of the lobby (`lobby`), or at Lock of the team rooms, the lobby in solo. */
export async function askRoster(w: Work, kind: "lobby" | "lock"): Promise<void> {
  const keys =
    kind === "lobby" || w.r.teams.length === 0 ? [LOBBY] : w.r.teams.map((t) => teamRoom(t.id));
  await request(w, "roster", {
    kind,
    channels: keys.map((k) => ({
      ...target(w.r, k),
      team_id: k.startsWith("team:") ? k.slice(5) : null,
    })),
  });
}

/** Re-sends one player's urgent message: their team and room (the "people" knob). */
export async function resendMessage(w: Work, entrantId: string): Promise<void> {
  const e = w.r.entrants.find((x) => x.id === entrantId);
  if (e === undefined) return;
  const team = w.r.teams.find((t) => t.members.some((m) => m.entrant_id === entrantId));
  await request(w, "messages", {
    messages: [
      {
        person: personOf(e),
        team: team?.name ?? null,
        to: target(w.r, team ? teamRoom(team.id) : LOBBY),
      },
    ],
  });
}

/** The rooms go when the run is over or cancelled. */
export async function releaseRooms(
  w: Work,
  reason: "finished" | "cancelled",
  channelIds = w.r.rooms.map((x) => x.channel_id),
): Promise<void> {
  if (channelIds.length === 0) return;
  await request(w, "release", { reason, channel_ids: channelIds });
}
