/**
 * The test-run cleanup's scope (#1034, contracts/tournament.md, Dev only: the test-run cleanup):
 * every id the other modules may hold of one Test Cup. Read from the module's own tables and from
 * the public event streams (the run's tournament events, and agenda's events about its items),
 * never from another module's data. Unioned with the ledger's earlier scope, so a rerun after the
 * Test Cup's rows went still knows them.
 */
import { type SqlClient, type StreamStore, tenantStream } from "@lanstage/kit";

export interface TestScope {
  tournament_id: string;
  session_ids: string[];
  /** The matches runs, from `tournament_sessions.run_id`. */
  run_ids: string[];
  match_ids: string[];
  /** Everyone in the run: sign-ups, interest, join requests, points and finalists. */
  user_ids: string[];
  /** The `user_ids` made for the run (`sim-…`, H2 #1035): all their data goes. */
  sim_user_ids: string[];
  /** Envelope ids of the run's events on the tournament's event stream (`tenantStream`). */
  event_ids: string[];
  /** Envelope ids of agenda's events about the run's items, and those items' ids. */
  agenda_event_ids: string[];
  agenda_item_ids: string[];
  art_urls: string[];
  /** Moments' overrides of the run's moments, from its cleanup's answer, for Screen's copies. */
  override_ids: string[];
}

const PAGE = 1000;

/** Every event on a stream, oldest first, as `[envelope id, data as JSON text, data]`. */
async function readStream(
  streams: StreamStore,
  stream: string,
): Promise<[string, string, Record<string, unknown>][]> {
  const out: [string, string, Record<string, unknown>][] = [];
  let after = "0";
  for (;;) {
    // BLOCK 0 would wait for ever on Valkey; 1 ms answers at once when nothing is left.
    const page = await streams.xread({ [stream]: after }, { blockMs: 1, count: PAGE });
    const entries = page.find(([name]) => name === stream)?.[1] ?? [];
    if (entries.length === 0) return out;
    for (const [entryId, fields] of entries) {
      after = entryId;
      try {
        const e = JSON.parse(fields.event ?? "{}") as { id?: string; data?: unknown };
        const data = (e.data ?? {}) as Record<string, unknown>;
        if (typeof e.id === "string") out.push([e.id, JSON.stringify(data), data]);
      } catch {
        // Not an envelope: nothing of the run's.
      }
    }
  }
}

// Ids are random tokens, so naming one anywhere in the data is exact enough.
const names = (json: string, ids: string[]) => ids.some((id) => json.includes(id));
const union = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])].sort();

async function column(c: SqlClient, sql: string, values: unknown[]): Promise<string[]> {
  const { rows } = await c.query(sql, values);
  return (rows as { v: string | null }[]).map((r) => r.v).filter((v): v is string => v !== null);
}

export async function gatherScope(
  c: SqlClient,
  streams: StreamStore,
  tenant: string,
  tournamentId: string,
  earlier: TestScope | null,
): Promise<TestScope> {
  const sessions = union(
    earlier?.session_ids,
    await column(c, `SELECT id AS v FROM tournament_sessions WHERE tournament_id = $1`, [
      tournamentId,
    ]),
  );
  const people = await column(
    c,
    `SELECT user_id AS v FROM tournament_registrations WHERE session_id = ANY($1)
     UNION SELECT user_id FROM tournament_interests WHERE session_id = ANY($1)
     UNION SELECT user_id FROM tournament_join_requests WHERE session_id = ANY($1)
     UNION SELECT user_id FROM tournament_points WHERE session_id = ANY($1)
     UNION SELECT user_id FROM tournament_finalists WHERE tournament_id = $2`,
    [sessions, tournamentId],
  );
  const users = union(earlier?.user_ids, people);
  const about = [tournamentId, ...sessions];
  const tournamentEvents = (await readStream(streams, tenantStream("tournament", tenant)))
    .filter(([, json]) => names(json, about))
    .map(([id]) => id);
  // Agenda's events name a session in the item's links; one about an item already removed names
  // only the item, so a second pass finds those by the items the first found.
  const agenda = await readStream(streams, tenantStream("agenda", tenant));
  const items = new Set(earlier?.agenda_item_ids ?? []);
  for (const [, json, data] of agenda) {
    const item = (data.item ?? {}) as { id?: unknown };
    if (names(json, about) && typeof item.id === "string") items.add(item.id);
  }
  const itemIds = [...items];
  const agendaEvents = agenda
    .filter(([, json]) => names(json, about) || names(json, itemIds))
    .map(([id]) => id);
  return {
    tournament_id: tournamentId,
    session_ids: sessions,
    run_ids: union(
      earlier?.run_ids,
      await column(c, `SELECT run_id AS v FROM tournament_sessions WHERE id = ANY($1)`, [sessions]),
    ),
    match_ids: union(
      earlier?.match_ids,
      await column(c, `SELECT id AS v FROM tournament_matches WHERE session_id = ANY($1)`, [
        sessions,
      ]),
    ),
    user_ids: users,
    sim_user_ids: users.filter((u) => u.startsWith("sim-")),
    event_ids: union(earlier?.event_ids, tournamentEvents),
    agenda_event_ids: union(earlier?.agenda_event_ids, agendaEvents),
    agenda_item_ids: union(itemIds),
    art_urls: union(
      earlier?.art_urls,
      await column(
        c,
        `SELECT game_art_url AS v FROM tournament_sessions WHERE id = ANY($1) AND game_art_url IS NOT NULL`,
        [sessions],
      ),
    ),
    override_ids: union(earlier?.override_ids),
  };
}
