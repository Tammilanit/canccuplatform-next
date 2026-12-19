/**
 * The footage store (#951; contracts/tournament.md, Footage): one crew queue for the clips and
 * photos the people taking part send (D22), the bot's #tournaments pickup and the #photos
 * reactions (D32 A). The crew's queue is the only gate: only an approved item reaches a screen,
 * and every item, a rejected one too, stays for the event's export until the crew deletes it.
 */
import type { SqlClient } from "@lanstage/kit";
import { invalid, notFound } from "./errors.js";
import { DEFAULT_HOSTS, hostOf } from "./footage-links.js";
import type { Body } from "./validate.js";
import { bool, int } from "./validate.js";

export type State = "pending" | "approved" | "rejected";
export const STATES: readonly State[] = ["pending", "approved", "rejected"];

export interface Settings {
  hosts: string[];
  clip_mb: number;
  photo_mb: number;
  shows_per_hour: number;
}

/** The mockup's defaults (D22): 200 MB a clip, 15 MB a photo, 3 showings an hour. */
export const DEFAULTS: Settings = {
  hosts: DEFAULT_HOSTS,
  clip_mb: 200,
  photo_mb: 15,
  shows_per_hour: 3,
};

export async function settingsOf(c: SqlClient): Promise<Settings> {
  const { rows } = await c.query(
    `SELECT hosts, clip_mb, photo_mb, shows_per_hour FROM tournament_footage_settings`,
  );
  return (rows[0] as Settings | undefined) ?? DEFAULTS;
}

export async function putSettings(c: SqlClient, b: Body, now: Date): Promise<Settings> {
  const was = await settingsOf(c);
  let hosts = was.hosts;
  if (b.hosts !== undefined) {
    if (!Array.isArray(b.hosts) || b.hosts.length > 50)
      throw invalid("hosts", "must be a list of at most 50 host names");
    hosts = [...new Set(b.hosts.map(hostOf))];
  }
  const next: Settings = {
    hosts,
    clip_mb: int(b, "clip_mb", 1, 4000, was.clip_mb),
    photo_mb: int(b, "photo_mb", 1, 30, was.photo_mb),
    shows_per_hour: int(b, "shows_per_hour", 1, 60, was.shows_per_hour),
  };
  await c.query(
    `INSERT INTO tournament_footage_settings (hosts, clip_mb, photo_mb, shows_per_hour, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (tenant_id) DO UPDATE SET hosts = $1, clip_mb = $2, photo_mb = $3, shows_per_hour = $4, updated_at = $5`,
    [next.hosts, next.clip_mb, next.photo_mb, next.shows_per_hour, now],
  );
  return next;
}

export interface Row {
  id: string;
  session_id: string | null;
  session_name: string | null;
  game_name: string | null;
  kind: "photo" | "clip" | "link";
  source: "hub" | "discord" | "photos";
  state: State;
  reason: string | null;
  link: string | null;
  copy: "none" | "saved" | "failed";
  file: string | null;
  type: string | null;
  bytes: string | number;
  original_file: string | null;
  original_bytes: string | number;
  codec: "ok" | "pending" | "working" | "warn";
  sound: boolean;
  pinned: boolean;
  push_at: Date | null;
  user_id: string | null;
  name: string;
  tagged: { user_id: string; name: string }[];
  created_at: Date;
  decided_at: Date | null;
}

/** The columns every read takes, with the session's name as the hub shows it. */
export const SELECT = `SELECT f.*, s.game_name,
  CASE WHEN s.id IS NULL THEN NULL WHEN s.label = '' THEN s.game_name ELSE s.game_name || ' ' || s.label END AS session_name
  FROM tournament_footage f
  LEFT JOIN tournament_sessions s ON s.tenant_id = f.tenant_id AND s.id = f.session_id`;

export const fileUrl = (id: string) => `/api/tournament/footage/${id}/file`;

export function footageView(r: Row) {
  return {
    id: r.id,
    session: r.session_id === null ? null : { id: r.session_id, name: r.session_name ?? "" },
    kind: r.kind,
    source: r.source,
    state: r.state,
    reason: r.reason,
    link: r.link,
    copy: r.copy,
    url: r.file === null ? null : fileUrl(r.id),
    type: r.type,
    bytes: Number(r.bytes),
    // `working` is the codec step under way: still pending to anyone reading.
    codec: r.codec === "working" ? "pending" : r.codec,
    sound: r.sound,
    pinned: r.pinned,
    sender: { user_id: r.user_id, name: r.name },
    tagged: r.tagged,
    created_at: r.created_at.toISOString(),
    decided_at: r.decided_at?.toISOString() ?? null,
  };
}
export type FootageView = ReturnType<typeof footageView>;

export async function rowOf(c: SqlClient, id: string, lock = false): Promise<Row> {
  const { rows } = await c.query(`${SELECT} WHERE f.id = $1${lock ? " FOR UPDATE OF f" : ""}`, [
    id,
  ]);
  const row = rows[0] as unknown as Row | undefined;
  if (row === undefined) throw notFound("footage");
  return row;
}

/** The crew's queue of one state, newest first, with the counts and the export's size. */
export async function queueOf(c: SqlClient, state: State) {
  const { rows } = await c.query(`${SELECT} WHERE f.state = $1 ORDER BY f.created_at DESC, f.id`, [
    state,
  ]);
  const counts = await c.query(
    `SELECT state, count(*)::int AS n FROM tournament_footage GROUP BY state`,
  );
  const by = Object.fromEntries(
    (counts.rows as { state: string; n: number }[]).map((r) => [r.state, r.n]),
  );
  return {
    footage: (rows as unknown as Row[]).map(footageView),
    counts: { pending: by.pending ?? 0, approved: by.approved ?? 0, rejected: by.rejected ?? 0 },
    export: await exportSize(c),
  };
}

/** What the export holds (D25: its size is shown before it starts). */
export async function exportSize(c: SqlClient) {
  const { rows } = await c.query(
    `SELECT (count(file) + count(original_file))::int AS files,
            coalesce(sum(bytes + original_bytes), 0)::bigint AS bytes,
            count(link)::int AS links
     FROM tournament_footage`,
  );
  const r = rows[0] as { files: number; bytes: string; links: number };
  return { files: r.files, bytes: Number(r.bytes), links: r.links };
}

export async function mineOf(c: SqlClient, userId: string) {
  const { rows } = await c.query(
    `${SELECT} WHERE f.user_id = $1 ORDER BY f.created_at DESC, f.id`,
    [userId],
  );
  return (rows as unknown as Row[]).map(footageView);
}

/**
 * The crew's decision on one item: approve or reject (with a short reason the sender sees), low
 * sound, pin, or show now. The row is locked, so a delete racing it finds it gone, never half done.
 */
export async function decide(c: SqlClient, id: string, b: Body, by: string, now: Date) {
  const row = await rowOf(c, id, true);
  const sets: string[] = [];
  const values: unknown[] = [];
  const set = (col: string, v: unknown) => {
    values.push(v);
    sets.push(`${col} = $${String(values.length)}`);
  };
  if (b.state !== undefined) {
    if (!STATES.includes(b.state as State))
      throw invalid("state", "must be pending, approved or rejected");
    set("state", b.state);
    set("decided_by_user_id", b.state === "pending" ? null : by);
    set("decided_at", b.state === "pending" ? null : now);
    const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 200) : "";
    set("reason", b.state === "rejected" && reason !== "" ? reason : null);
  }
  if (b.sound !== undefined) set("sound", bool(b, "sound", row.sound));
  if (b.pinned !== undefined) set("pinned", bool(b, "pinned", row.pinned));
  if (b.show_now === true) set("push_at", now);
  if (sets.length > 0) {
    values.push(id);
    await c.query(
      `UPDATE tournament_footage SET ${sets.join(", ")} WHERE id = $${String(values.length)}`,
      values,
    );
  }
  return footageView(await rowOf(c, id));
}

/** The crew's delete: the row goes; the caller removes its files and gives their bytes back. */
export async function deleteRow(c: SqlClient, id: string) {
  const { rows } = await c.query(
    `DELETE FROM tournament_footage WHERE id = $1 RETURNING file, bytes, original_file, original_bytes`,
    [id],
  );
  const r = rows[0] as
    | { file: string | null; bytes: string; original_file: string | null; original_bytes: string }
    | undefined;
  if (r === undefined) throw notFound("footage");
  return {
    files: [r.file, r.original_file].filter((f): f is string => f !== null),
    bytes: Number(r.bytes) + Number(r.original_bytes),
  };
}

/** The privacy export's part (D16): the items the person sent and those they are tagged in. */
export async function footageOfPerson(c: SqlClient, user: string) {
  const { rows } = await c.query(
    `SELECT id, session_id, kind, source, state, link, created_at,
       CASE WHEN user_id = $1 THEN 'sent' ELSE 'tagged' END AS role,
       (SELECT jsonb_agg(t->>'name') FROM jsonb_array_elements(tagged) t) AS tagged
     FROM tournament_footage
     WHERE user_id = $1 OR tagged @> jsonb_build_array(jsonb_build_object('user_id', $1::text))
     ORDER BY created_at, id`,
    [user],
  );
  return rows;
}

/**
 * The privacy delete's part: the footage stays for the event's video (D22), as the results do,
 * but no longer says who sent it or who is in it; the crew delete an item on request (as D9's).
 */
export async function forgetFootage(c: SqlClient, user: string, removed: string): Promise<void> {
  await c.query(
    `UPDATE tournament_footage SET user_id = NULL, discord_user_id = NULL, name = $2 WHERE user_id = $1`,
    [user, removed],
  );
  await c.query(
    `UPDATE tournament_footage SET tagged = (SELECT COALESCE(jsonb_agg(t), '[]'::jsonb)
       FROM jsonb_array_elements(tagged) t WHERE t->>'user_id' <> $1)
     WHERE tagged @> jsonb_build_array(jsonb_build_object('user_id', $1::text))`,
    [user],
  );
  await c.query(
    `UPDATE tournament_footage SET decided_by_user_id = NULL WHERE decided_by_user_id = $1`,
    [user],
  );
}
