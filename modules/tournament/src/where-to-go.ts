/**
 * The urgent "where to go" (#948, moved from #129; design section 5, U22 C): a registered player
 * not in voice at Announce, or missing from a solo session's Lock roster, and each re-send on the
 * people knob, become one personal `tournament.player.where_to_go`, which Notify's `tournament`
 * topic delivers by its rules (D11: a player's `discord_dm: false` holds the DM back, one without
 * push still gets the DM fallback). The bot only moves people; it never messages them itself.
 *
 * The same answers feed the screen's "not in voice" list (U22) and the lobby's "who is in, who is
 * missing" (the latest lobby roster), kept on the session (migration 004).
 */
import type { Event, SqlClient } from "@lanstage/kit";
import type { AppDeps } from "./http.js";
import { onSession } from "./store.js";
import type { Work } from "./store.js";
import type { Actor, Person } from "./types.js";

const BOT: Actor = { user_id: null, name: "the bot" };

type Data = Record<string, unknown>;
type Reason = "announce" | "lock" | "resend";

export interface Missing {
  user_id: string | null;
  name: string;
  team: string | null;
  room: string | null;
  match_id: string | null;
  at: string;
}

const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

function personOf(v: unknown): Person | null {
  const p = (v ?? {}) as Data;
  const name = str(p.name);
  if (name === null) return null;
  return { user_id: str(p.user_id), discord_user_id: str(p.discord_user_id), name };
}

/** One player's message; someone without a platform account has nobody to reach (U12 B). */
function tell(
  w: Work,
  reason: Reason,
  person: Person,
  team: string | null,
  room: { room_key: string; name: string } | null,
  matchId: string | null,
): void {
  if (person.user_id === null) return;
  const userId = person.user_id;
  w.emit("tournament.player.where_to_go", () => ({
    reason,
    match_id: matchId,
    user_ids: [userId],
    person,
    team,
    room,
  }));
}

const roomNamed = (w: Work, key: string | null, given?: string | null) =>
  key === null ? null : { room_key: key, name: given ?? w.l.s.rooms[key] ?? key };

/**
 * Presence data is kept only until the session finishes or is cancelled (contracts/tournament.md),
 * so a late or re-sent answer or roster after that writes nothing back.
 */
const over = (w: Work) => w.l.s.status === "finished" || w.l.s.status === "cancelled";

/** The screen's list after Announce: this match's not-in-voice players replace its earlier ones. */
async function keepMissing(w: Work, matchId: string | null, rows: Missing[]): Promise<void> {
  if (over(w)) return;
  const kept = (w.l.s.not_in_voice as unknown as Missing[]).filter((m) => m.match_id !== matchId);
  await w.c.query(`UPDATE tournament_sessions SET not_in_voice = $2 WHERE id = $1`, [
    w.l.s.id,
    JSON.stringify([...kept, ...rows]),
  ]);
  w.touch();
}

/**
 * The bot's answer to a run's move. Only an announce's moves carry a `team` (contracts/matches.md,
 * The Discord work), so a move to the lobby, which is not urgent, tells nobody.
 */
async function answered(w: Work, requestId: string, data: Data): Promise<void> {
  const request = w.l.s.run?.requests.find((q) => q.id === requestId);
  const missing = list(data.not_in_voice).filter((x) => typeof x.team === "string");
  // An answer with nobody missing still counts: it empties the match's earlier rows. A lobby
  // move's answer names its people with no team: it says nothing of who is missing from the
  // teams, so it keeps the match's rows (#1253).
  if (request === undefined) return;
  const answeredFor = [...list(data.moved), ...list(data.not_in_voice), ...list(data.not_moved)];
  if (answeredFor.length > 0 && answeredFor.every((x) => typeof x.team !== "string")) return;
  const rows: Missing[] = [];
  for (const entry of missing) {
    const person = personOf(entry);
    if (person === null) continue;
    const room = (entry.room ?? {}) as Data;
    const named = roomNamed(w, str(room.room_key), str(room.name));
    const team = str(entry.team);
    tell(w, "announce", person, team, named, request.match_id);
    rows.push({
      user_id: person.user_id,
      name: person.name,
      team,
      room: named?.name ?? null,
      match_id: request.match_id,
      at: w.now.toISOString(),
    });
  }
  await keepMissing(w, request.match_id, rows);
}

/** The people knob: matches asks for these messages again (`matches.run.messages_requested`). */
export function resent(w: Work, data: Data): void {
  for (const m of list(data.messages)) {
    const person = personOf(m.person);
    if (person === null) continue;
    const to = (m.to ?? {}) as { room_key?: unknown };
    tell(w, "resend", person, str(m.team), roomNamed(w, str(to.room_key)), str(data.match_id));
  }
}

/**
 * A roster snapshot: the lobby's is the screen's "who is in, who is missing" (names only; a
 * walk-in is never named, scoring decides who they are); at Lock of a solo session, which has no
 * Announce, who is missing is told the lobby.
 */
export async function rosterTaken(w: Work, data: Data): Promise<void> {
  const roster = (data.roster ?? {}) as Data;
  const rows = list(roster.rows);
  const names = (status: string) =>
    rows.flatMap((r) => {
      const p = personOf(r.person);
      return r.status === status && p !== null ? [p] : [];
    });
  if (roster.kind === "lobby") {
    if (over(w)) return;
    const kept = {
      captured_at: str(roster.captured_at) ?? w.now.toISOString(),
      present: names("present").map((p) => p.name),
      missing: names("missing").map((p) => p.name),
    };
    await w.c.query(`UPDATE tournament_sessions SET lobby_roster = $2 WHERE id = $1`, [
      w.l.s.id,
      JSON.stringify(kept),
    ]);
    w.touch();
    return;
  }
  if (roster.kind !== "lock" || w.l.s.settings.team_size > 1) return;
  const lobby = roomNamed(w, "lobby");
  for (const p of names("missing")) tell(w, "lock", p, null, lobby, null);
}

/** A `bot.*` event, inside its tenant (the bus sets it): the answers to the run's moves. */
export async function handleBotEvent(deps: AppDeps, event: Event): Promise<void> {
  if (event.type !== "bot.voice_members.moved") return;
  const ref = (event.data.ref ?? {}) as Data;
  if (ref.module !== "matches" || typeof ref.id !== "string") return;
  const requestId = ref.id;
  await deps.db.tenant(async (c: SqlClient) => {
    const { rows } = await c.query(
      `SELECT id FROM tournament_sessions WHERE run -> 'requests' @> $1::jsonb`,
      [JSON.stringify([{ id: requestId }])],
    );
    const session = (rows[0] as { id: string } | undefined)?.id;
    if (session === undefined) return;
    const fresh = await c.query(
      `INSERT INTO tournament_seen (event_id, at) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING event_id`,
      [event.id, deps.now()],
    );
    if (fresh.rows.length === 0) return;
    await onSession(deps, c, session, BOT, (w) => answered(w, requestId, event.data));
  });
  await deps.outbox.flush();
}

/**
 * The hub's privacy delete (D16): the caller's name leaves the lobby's roster (names only, by the
 * name they signed up with) and their rows the not-in-voice list. Before their sign-ups go.
 */
export async function forgetPresence(c: SqlClient, user: string): Promise<void> {
  const without = (key: string) =>
    `(SELECT COALESCE(jsonb_agg(n), '[]'::jsonb) FROM jsonb_array_elements(lobby_roster->'${key}') n
      WHERE n #>> '{}' NOT IN (SELECT r.name FROM tournament_registrations r WHERE r.session_id = s.id AND r.user_id = $1))`;
  await c.query(
    `UPDATE tournament_sessions s SET lobby_roster = jsonb_set(jsonb_set(lobby_roster, '{present}', ${without("present")}), '{missing}', ${without("missing")})
     WHERE lobby_roster IS NOT NULL AND EXISTS (SELECT 1 FROM tournament_registrations r WHERE r.session_id = s.id AND r.user_id = $1)`,
    [user],
  );
  await c.query(
    `UPDATE tournament_sessions SET not_in_voice = (SELECT COALESCE(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(not_in_voice) e WHERE e->>'user_id' IS DISTINCT FROM $1)
     WHERE not_in_voice @> jsonb_build_array(jsonb_build_object('user_id', $1::text))`,
    [user],
  );
}
