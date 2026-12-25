/**
 * Surges from the bot's minute counts (contracts/games.md, Surges): each counted minute is kept
 * for 48 hours (the rise's ground and the 24-hour preview, O2) and run through the rule once, in
 * the transaction that writes its events to the outbox.
 */
import type { Outbox, SettingValue, SqlClient } from "@lanstage/kit";
import { RISE_WINDOW_MS, step } from "./surge-rule.js";
import type { Minute, Since, Surge, SurgeRule } from "./surge-rule.js";

/** The defaults of admin's declarations (O1 A). */
export const DEFAULT_RULE: SurgeRule = { on: true, threshold: 4, rise: 2, cooldownMinutes: 15 };
/** `surge_rise`'s values: off, +2 or +4. */
export const RISES: Record<string, number> = { off: 0, "2": 2, "4": 4 };
export const KEEP_MS = 48 * 3600_000;
/** The longest cool-down the settings allow: older ended surges hold nothing. */
const MAX_COOLDOWN_MS = 1440 * 60_000;

/** The rule from the event's settings (module `games`), each key falling back to its default. */
export function ruleOf(get: (key: string, fallback: SettingValue) => SettingValue): SurgeRule {
  return {
    on: get("surges", true) === true,
    threshold: Number(get("surge_threshold", DEFAULT_RULE.threshold)),
    rise: RISES[String(get("surge_rise", "2"))] ?? DEFAULT_RULE.rise,
    cooldownMinutes: Number(get("surge_cooldown_minutes", DEFAULT_RULE.cooldownMinutes)),
  };
}

export const riseName = (rise: number): string => (rise === 0 ? "off" : String(rise));

export function minuteOf(row: { counted_at: Date; counts: Record<string, number> }): Minute {
  return { at: row.counted_at.getTime(), counts: new Map(Object.entries(row.counts)) };
}

/** Each game's name at this event, for the events and the preview. */
export async function namesOf(c: SqlClient, ids: string[]): Promise<Map<string, string>> {
  const { rows } = await c.query(
    `SELECT id, coalesce(own_name, name) AS name FROM games_entries WHERE id = ANY($1)`,
    [ids],
  );
  return new Map((rows as { id: string; name: string }[]).map((r) => [r.id, r.name]));
}

/** The un-ignore times of `ids` since `after` (the rule's `since`); older ones hold no minute. */
export async function unignoredSince(c: SqlClient, ids: string[], after: Date): Promise<Since> {
  const { rows } = await c.query(
    `SELECT id, unignored_at FROM games_entries WHERE id = ANY($1) AND unignored_at >= $2`,
    [ids, after],
  );
  return new Map(
    (rows as { id: string; unignored_at: Date }[]).map((r) => [r.id, r.unignored_at.getTime()]),
  );
}

/**
 * One counted minute: kept, then run through the rule. A minute counted before (a second
 * delivery, another container) does nothing; one older than the newest kept is late and only
 * kept; with `rule` null (admin's settings unread) the minute is kept and nothing starts or ends.
 */
export async function countMinute(
  c: SqlClient,
  outbox: Outbox,
  at: Date,
  counts: Map<string, number>,
  rule: SurgeRule | null,
): Promise<void> {
  // One minute at a time per event, across containers: the state below is read, then written.
  await c.query(`SELECT pg_advisory_xact_lock(hashtext('games_surges/' || current_setting('lanstage.tenant')))`, []); // prettier-ignore
  const kept = await c.query(
    `INSERT INTO games_minutes (counted_at, counts) VALUES ($1, $2)
     ON CONFLICT DO NOTHING RETURNING 1`,
    [at, JSON.stringify(Object.fromEntries(counts))],
  );
  if (kept.rows.length === 0) return;
  const oldest = new Date(at.getTime() - KEEP_MS);
  await c.query(`DELETE FROM games_minutes WHERE counted_at < $1`, [oldest]);
  await c.query(`DELETE FROM games_surges WHERE ended_at < $1`, [oldest]);
  if (rule === null) return;
  const later = await c.query(`SELECT 1 FROM games_minutes WHERE counted_at > $1 LIMIT 1`, [at]);
  if (later.rows.length > 0) return;

  const { rows: past } = await c.query(
    `SELECT counted_at, counts FROM games_minutes WHERE counted_at >= $1 AND counted_at < $2`,
    [new Date(at.getTime() - RISE_WINDOW_MS), at],
  );
  const { rows: held } = await c.query(
    `SELECT game_id, started_at, ended_at, players, below FROM games_surges
     WHERE ended_at IS NULL OR started_at > $1`,
    [new Date(at.getTime() - MAX_COOLDOWN_MS)],
  );
  const surges: Surge[] = held.map((r) => ({
    game_id: r.game_id as string,
    started_at: (r.started_at as Date).getTime(),
    ended_at: r.ended_at === null ? null : (r.ended_at as Date).getTime(),
    players: r.players as number,
    below: r.below as number,
  }));
  const history = (past as { counted_at: Date; counts: Record<string, number> }[]).map(minuteOf);
  const since = await unignoredSince(c, [...counts.keys()], new Date(at.getTime() - RISE_WINDOW_MS)); // prettier-ignore
  const r = step(rule, history, { at: at.getTime(), counts }, { surges }, since);

  for (const s of r.state.surges) {
    if (s.ended_at !== null && s.ended_at !== at.getTime()) continue;
    await c.query(
      `INSERT INTO games_surges (game_id, started_at, ended_at, players, below)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id, game_id, started_at)
       DO UPDATE SET ended_at = EXCLUDED.ended_at, below = EXCLUDED.below`,
      [s.game_id, new Date(s.started_at), s.ended_at === null ? null : new Date(s.ended_at), s.players, s.below], // prettier-ignore
    );
  }
  const names = await namesOf(
    c,
    [...r.started, ...r.ended].map((s) => s.game_id),
  );
  for (const s of r.ended) {
    const game = { id: s.game_id, name: names.get(s.game_id) ?? "" };
    await outbox.add(c, "games.surge.ended", { game, players: s.players }, { version: 1 });
  }
  for (const s of r.started) {
    // No cover art is served yet: `cover_url` is null until an entry has one.
    const game = { id: s.game_id, name: names.get(s.game_id) ?? "", cover_url: null };
    await outbox.add(
      c,
      "games.surge.started",
      { game, players: s.players, threshold: rule.threshold },
      { version: 1 },
    );
  }
}
