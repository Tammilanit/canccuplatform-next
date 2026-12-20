/**
 * A settled run as season points (contracts/tournament.md, Season points and standings), with
 * what the scoring page published (design section 7): each person's place through the points
 * table, a no-show's points, the awards given on their row, their game stats and the sources that
 * put them in the result. A walk-in the game master scored is registered now (U17, D21). Score
 * ready is the result's version 1 (D7), and the reveal (`tournament.result.revealed`) carries the
 * winners, the awards and how the standings moved, for the screens.
 */
import { points as pointsOf } from "@lanstage/tourney-core";
import type { SqlClient } from "@lanstage/kit";
import { pointsRows, resultsOf, standingsOf } from "./points.js";
import type { Published } from "./scoring.js";
import type { AwardGiven, SheetRow } from "./scoring-sheet.js";
import type { Work } from "./store.js";
import type { Person, PointsTable, RunPlacement, RunView } from "./types.js";
import { isBracket } from "./views.js";

interface Entry {
  person: Person;
  place: number | null;
  team_id: string | null;
  side_name: string;
  no_show: boolean;
  awards: { id: string; name: string; points: number; reason?: string }[];
  game_stats: Record<string, number>;
  sources: SheetRow["sources"] | null;
}

const placing = (table: PointsTable, place: number | null) =>
  pointsOf({ ranks: table.ranks, rest: table.rest, no_show: table.no_show }, place);

async function publishedOf(c: SqlClient, sessionId: string): Promise<Published[]> {
  const { rows } = await c.query(
    `SELECT published FROM tournament_sheets WHERE session_id = $1 AND published IS NOT NULL ORDER BY match_id`,
    [sessionId],
  );
  return (rows as { published: Published }[]).map((r) => r.published);
}

const awardsFor = (awards: AwardGiven[], key: string) =>
  awards
    .filter((a) => a.key === key)
    // The crew's own award or extra points (D28) has no award type: its id is `extra`.
    // The reason is the screens' one line under the award (#1090, r2-08a).
    .map((a) => ({ id: a.award_id ?? "extra", name: a.name, points: a.points, reason: a.reason }));

/** The stats of every match the person played, added up (a bracket has several). */
function addStats(into: Record<string, number>, more: Record<string, number>) {
  for (const [k, v] of Object.entries(more)) into[k] = (into[k] ?? 0) + v;
}

export function entriesOf(run: RunView, sheets: Published[], bracket: boolean): Entry[] {
  const sideName = (p: RunPlacement) =>
    run.teams.find((t) => t.id === p.team_id)?.name ?? p.people.map((x) => x.name).join(", ");
  // A session that is not a bracket and was placed by taps: its places are the sheet's (a side
  // not tapped took part), so a walk-in can be placed too.
  const tapped = !bracket && sheets[0]?.kind === "placements" ? sheets[0] : null;
  const out: Entry[] = [];
  const ordered = [...(run.placements ?? [])].sort(
    (a, b) => (a.place ?? Infinity) - (b.place ?? Infinity),
  );
  for (const p of ordered) {
    for (const [i, person] of p.people.entries()) {
      const key = `e:${p.entrant_ids[i] ?? ""}`;
      const all = sheets.flatMap((s) => s.rows.filter((r) => r.key === key));
      // A row left out (skip) counts for nothing, as in the preview (draftPoints); a person
      // left out of every sheet gets no points row at all.
      const rows = all.filter((r) => r.status !== "skip");
      if (all.length > 0 && rows.length === 0) continue;
      const e: Entry = {
        person,
        place: tapped === null ? p.place : tapped.order.indexOf(p.side_id) + 1 || null,
        team_id: p.team_id,
        side_name: sideName(p),
        no_show: rows.length > 0 && rows.every((r) => r.status === "no_show"),
        awards: sheets
          .filter((s) => !s.rows.some((r) => r.key === key && r.status === "skip"))
          .flatMap((s) => awardsFor(s.awards, key)),
        game_stats: {},
        sources: rows.at(-1)?.sources ?? null,
      };
      for (const r of rows) addStats(e.game_stats, r.game_stats);
      if (e.no_show) e.place = null;
      out.push(e);
    }
  }
  const placedIn = new Map(ordered.map((p) => [p.side_id, p]));
  // A walk-in scored in several sheets (bracket rounds) is one entry: later sheets add to it.
  const walkIns = new Map<string, Entry>();
  for (const s of sheets) {
    for (const r of s.rows) {
      if (!r.key.startsWith("p:") || r.status !== "played" || r.person === null) continue;
      const uid = r.person.user_id;
      // The row's key, not the user id: a walk-in known only by Discord id or name is one too.
      const again = walkIns.get(r.key);
      if (again !== undefined) {
        again.awards.push(...awardsFor(s.awards, r.key));
        addStats(again.game_stats, r.game_stats);
        continue;
      }
      if (out.some((e) => e.person.user_id !== null && e.person.user_id === uid)) continue;
      const side = r.side_id === null ? undefined : placedIn.get(r.side_id);
      const entry: Entry = {
        person: r.person,
        place:
          tapped !== null
            ? tapped.order.indexOf(r.side_id ?? r.key) + 1 || null
            : (side?.place ?? null),
        team_id: side?.team_id ?? null,
        side_name: side === undefined ? r.person.name : sideName(side),
        no_show: false,
        awards: awardsFor(s.awards, r.key),
        game_stats: { ...r.game_stats },
        sources: r.sources,
      };
      out.push(entry);
      walkIns.set(r.key, entry);
    }
  }
  return out;
}

/** Season points of a settled run (DELETE + INSERT: the same run settles to the same rows). */
export async function settleSession(w: Work, run: RunView) {
  const { c, l } = w;
  const table = l.t.settings.points;
  const sheets = await publishedOf(c, l.s.id);
  const entries = entriesOf(run, sheets, isBracket(l.s));
  await c.query(`DELETE FROM tournament_points WHERE session_id = $1`, [l.s.id]);
  for (const [i, e] of entries.entries()) {
    const base = e.no_show ? table.no_show : placing(table, e.place);
    const awards = e.awards.reduce((n, a) => n + a.points, 0);
    await c.query(
      `INSERT INTO tournament_points (session_id, position, user_id, discord_user_id, name, rank, team_id, side_name,
         points_placing, awards, points, game_stats, sources, no_show)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        l.s.id,
        i + 1,
        e.person.user_id,
        e.person.discord_user_id,
        e.person.name,
        e.place,
        e.team_id,
        e.side_name,
        base,
        JSON.stringify(e.awards),
        base + awards,
        JSON.stringify(e.game_stats),
        e.sources === null ? null : JSON.stringify(e.sources),
        e.no_show,
      ],
    );
    // A walk-in the game master scored is registered now, as the crew's latecomer.
    if (e.person.user_id !== null && !l.registrations.some((r) => r.user_id === e.person.user_id))
      await c.query(
        `INSERT INTO tournament_registrations (session_id, user_id, discord_user_id, name, state, added_by, registered_at)
         VALUES ($1, $2, $3, $4, 'registered', 'crew', $5) ON CONFLICT DO NOTHING`,
        [l.s.id, e.person.user_id, e.person.discord_user_id, e.person.name, w.now],
      );
  }
  return resultsOf(await pointsRows(c, l.s.id));
}

/** Every award of these results, each with its person: the reveal's second beat. */
export const awardsOf = (results: ReturnType<typeof resultsOf>) =>
  results.flatMap((r) =>
    r.players.flatMap(
      (p) =>
      p.awards.map((a) => ({ person: p.person, id: a.id, name: a.name, points: a.points, reason: a.reason })), // prettier-ignore
    ),
  );

/** How the session moved the standings, for its own people (the reveal's last beat). */
export async function movesOf(w: Work, people: Person[]) {
  const tid = w.l.s.tournament_id;
  const before = await standingsOf(w.c, tid, { without: w.l.s.id });
  const after = await standingsOf(w.c, tid);
  const ids = new Set(people.flatMap((p) => (p.user_id === null ? [] : [p.user_id])));
  return after
    .filter((a) => ids.has(a.person.user_id ?? ""))
    .map((a) => ({
      person: a.person,
      before: before.find((b) => b.person.user_id === a.person.user_id)?.rank ?? null,
      after: a.rank,
      points: a.points,
    }));
}

/**
 * The reveal on the hall screen (design section 6: winners, then awards, then the standings
 * sliding): after a session's Score ready with how the standings moved, or after a bracket
 * match's with its winner and the awards given in it (the standings move at the bracket's end).
 */
export async function reveal(
  w: Work,
  matchId: string | null,
  results: unknown[],
  awards: { person: Person; id?: string; name: string; points: number; reason?: string }[],
  moves: Awaited<ReturnType<typeof movesOf>>,
): Promise<void> {
  const { rows } = await w.c.query(
    `SELECT leaderboard_version FROM tournament_tournaments WHERE id = $1`,
    [w.l.s.tournament_id],
  );
  const version = (rows[0] as { leaderboard_version: number }).leaderboard_version;
  // The venue screen holds the reveal a few minutes (screen-feed.ts), from this copy.
  const kept = { match_id: matchId, results, awards, moves, at: w.now.toISOString() };
  await w.c.query(`UPDATE tournament_sessions SET reveal = $2 WHERE id = $1`, [
    w.l.s.id,
    JSON.stringify(kept),
  ]);
  w.emit("tournament.result.revealed", () => ({
    match_id: matchId,
    results,
    awards,
    moves,
    leaderboard_version: version,
  }));
}

/** The awards a bracket match's published sheet gave, each with its person. */
export async function matchAwards(c: SqlClient, matchId: string) {
  const { rows } = await c.query(
    `SELECT published FROM tournament_sheets WHERE match_id = $1 AND published IS NOT NULL`,
    [matchId],
  );
  const p = (rows[0] as { published: Published } | undefined)?.published;
  return p === undefined ? [] : sheetAwards(p);
}

/** A published sheet's awards with their people; one given to a left-out row counts nowhere (entriesOf). */
export const sheetAwards = (p: Published) =>
  p.awards.flatMap((a) => {
    const row = p.rows.find((r) => r.key === a.key);
    return row?.person == null || row.status === "skip"
      ? []
      : [{ person: row.person, id: a.award_id ?? "extra", name: a.name, points: a.points, reason: a.reason }]; // prettier-ignore
  });
