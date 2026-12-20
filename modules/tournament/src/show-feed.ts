/**
 * The evening's stories in the screens' read (#950; contracts/tournament.md, The screens' read):
 * the tournament's finished points rows, its standings before the evening and its Moment photo,
 * read for show.ts. Points rows with no person (a removed player's) are left out.
 */
import type { SqlClient } from "@lanstage/kit";
import { standingsOf } from "./points.js";
import { showOf } from "./show.js";
import type { ShowRow, ShowStanding } from "./show.js";

/** The evening: the sessions that started this long before now are tonight's. */
export const EVENING_MS = 12 * 3_600_000;
const MOMENT_SLOT = "moment";

type Standings = Awaited<ReturnType<typeof standingsOf>>;

const asStandings = (rows: Standings): ShowStanding[] =>
  rows.flatMap((r) =>
    r.person.user_id === null
      ? []
      : [{ user_id: r.person.user_id, name: r.person.name, rank: r.rank, points: r.points }],
  );

export async function showFeed(
  c: SqlClient,
  tournamentId: string,
  standings: Standings,
  now: number,
) {
  const since = now - EVENING_MS;
  const { rows } = await c.query(
    `SELECT p.session_id, p.user_id, p.name, p.rank, p.side_name, p.points, p.awards, p.game_stats,
       s.starts_at, s.game_name, s.label, s.is_final
     FROM tournament_points p
     JOIN tournament_sessions s ON s.tenant_id = p.tenant_id AND s.id = p.session_id
     WHERE s.tournament_id = $1 AND s.status = 'finished' AND p.user_id IS NOT NULL AND NOT p.no_show
     ORDER BY s.starts_at, s.id, p.position`,
    [tournamentId],
  );
  const shown: ShowRow[] = (
    rows as (Omit<ShowRow, "session" | "starts_at"> & {
      game_name: string;
      label: string;
      starts_at: Date | string;
    })[]
  ).map(({ game_name, label, starts_at, ...r }) => ({
    ...r,
    session: label === "" ? game_name : `${game_name} ${label}`,
    starts_at: new Date(starts_at).toISOString(),
  }));
  const tonight = [
    ...new Set(shown.filter((r) => Date.parse(r.starts_at) >= since).map((r) => r.session_id)),
  ];
  const before = tonight.length === 0 ? [] : await standingsOf(c, tournamentId, { without: tonight }); // prettier-ignore
  const photo = await c.query(
    `SELECT id FROM tournament_photos WHERE tournament_id = $1 AND slot = $2`,
    [tournamentId, MOMENT_SLOT],
  );
  const photoId = (photo.rows[0] as { id: string } | undefined)?.id;
  return showOf({
    rows: shown,
    since,
    standings: asStandings(standings),
    before: asStandings(before),
    momentPhoto: photoId === undefined ? null : `/api/tournament/photos/${photoId}`,
  });
}
