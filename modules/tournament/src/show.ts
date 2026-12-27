/**
 * The evening's stories on the screens (#950; step 7 plan, The screens live around the tournament,
 * sheet 24's Evening views): player spotlights, game-stat highlights, a rivalry, the biggest
 * climber, the latest session's recap and the best moments. Pure, from the tournament's finished
 * points rows (the placings, the awards and the reader's game stats) and its standings now and
 * before the evening; show-feed.ts reads them. Only rows with a person in them count: a removed
 * player's rows have none (privacy.ts), so their name never comes back in a story.
 */
import { cardOf, cardView } from "./player-card.js";
import { place } from "./screen-extras.js";

export interface ShowRow {
  session_id: string;
  /** The session as the player card names it: the game and the session's label. */
  session: string;
  starts_at: string;
  is_final: boolean;
  user_id: string;
  name: string;
  rank: number | null;
  side_name: string;
  points: number;
  awards: { name: string; points: number }[];
  game_stats: Record<string, number | null>;
}

export interface ShowStanding {
  user_id: string;
  name: string;
  rank: number;
  points: number;
}

export interface ShowInput {
  /** Every finished session's rows of the tournament, in time order. */
  rows: ShowRow[];
  /** Where the evening starts: the sessions from then on are tonight's. */
  since: number;
  standings: ShowStanding[];
  /** The standings without tonight's sessions, for the climber. */
  before: ShowStanding[];
  /** The tournament's Moment photo (D9), beside the best moments. */
  momentPhoto: string | null;
}

const initial = (name: string) => Array.from(name.trim())[0]?.toUpperCase() ?? "?";
const who = (name: string) => ({ name, initial: initial(name) });
const SPOTLIGHTS = 6;
const MOMENTS = 8;

/** The reader's stats as the night's highlights, in the order they are dealt. */
const STATS: { stat: string; title: string; short: string }[] = [
  { stat: "kills", title: "Most kills tonight", short: "Most kills" },
  { stat: "score", title: "Highest score tonight", short: "Highest score" },
  { stat: "assists", title: "Most assists tonight", short: "Most assists" },
  { stat: "deaths", title: "Most deaths tonight", short: "Most deaths" },
];

const byPerson = (rows: ShowRow[]) => {
  const out = new Map<string, ShowRow[]>();
  for (const r of rows) out.set(r.user_id, [...(out.get(r.user_id) ?? []), r]);
  return out;
};

/** The one person with the most of `value`, or null on a tie between people or at 0. */
function topOne<T>(items: T[], person: (x: T) => string, value: (x: T) => number): T | null {
  const top = Math.max(0, ...items.map(value));
  const tops = items.filter((x) => value(x) === top);
  return top > 0 && new Set(tops.map(person)).size === 1 ? (tops[0] as T) : null;
}

/** The run of sessions, up to the person's latest, that `hit` held for. */
function runOf(played: ShowRow[], hit: (r: ShowRow) => boolean): number {
  let n = 0;
  for (const r of [...played].reverse()) {
    if (!hit(r)) break;
    n += 1;
  }
  return n;
}

const mvps = (rows: ShowRow[]) =>
  rows.reduce((n, r) => n + r.awards.filter((a) => a.name.trim().toUpperCase() === "MVP").length, 0); // prettier-ignore

/** The best stat of these rows: the first of STATS one person leads alone. */
function bestStat(rows: ShowRow[]) {
  for (const s of STATS) {
    const read = rows.filter((r) => typeof r.game_stats[s.stat] === "number");
    const top = topOne(
      read,
      (r) => r.user_id,
      (r) => r.game_stats[s.stat] as number,
    );
    if (top !== null) return { ...s, row: top, value: top.game_stats[s.stat] as number };
  }
  return null;
}

/**
 * Each tonight's player's story, the strongest first: none for an evening with no story. Its kind
 * and run come beside the English (#1648), so a screen words it in its event's language.
 */
function headlineOf(played: ShowRow[], tonight: ShowRow[], mostMvps: string | null) {
  const wins = runOf(played, (r) => r.rank === 1);
  const podiums = runOf(played, (r) => r.rank !== null && r.rank <= 3);
  const firstWins = played.filter((r) => r.rank === 1);
  const story = (headline: string, headline_kind: string, headline_n: number | null = null) => ({ headline, headline_kind, headline_n }); // prettier-ignore
  if (wins >= 2) return story(`${String(wins)} wins in a row`, "wins", wins);
  if (podiums >= 3) return story(`${String(podiums)} podiums in a row`, "podiums", podiums);
  if (mostMvps === played[0]?.user_id) return story("Most MVPs tonight", "most_mvps");
  if (firstWins.length === 1 && tonight.includes(firstWins[0] as ShowRow)) return story("First win ever", "first_win"); // prettier-ignore
  return null;
}

function spotlightsOf(x: ShowInput, tonight: ShowRow[]) {
  const all = byPerson(x.rows);
  const tonightBy = byPerson(tonight);
  const counts = [...tonightBy].map(([id, rows]) => ({ id, n: mvps(rows) }));
  const mostMvps =
    topOne(
      counts,
      (c) => c.id,
      (c) => c.n,
    )?.id ?? null;
  const rank = (id: string) => x.standings.find((s) => s.user_id === id)?.rank ?? Infinity;
  const cards = [...tonightBy.keys()]
    .sort((a, b) => rank(a) - rank(b))
    .flatMap((id) => {
      const played = all.get(id) ?? [];
      const headline = headlineOf(played, tonightBy.get(id) ?? [], mostMvps);
      const last = played.at(-1) as ShowRow;
      if (headline === null) return [];
      const s = x.standings.find((r) => r.user_id === id) ?? null;
      const card = cardOf({ user_id: id, name: last.name }, s, played);
      return [{ ...cardView(card, null), ...headline }];
    })
    .slice(0, SPOTLIGHTS);
  return cards.length === 0 ? null : { title: "Spotlight", cards };
}

function statHighlightsOf(tonight: ShowRow[]) {
  const cards = STATS.flatMap((s) => {
    const read = tonight.filter((r) => typeof r.game_stats[s.stat] === "number");
    const top = topOne(
      read,
      (r) => r.user_id,
      (r) => r.game_stats[s.stat] as number,
    );
    if (top === null) return [];
    const value = top.game_stats[s.stat] as number;
    return [
      {
        stat: s.stat,
        title: s.title,
        ...who(top.name),
        value,
        text: `${String(value)} ${s.stat}`,
        session: top.session,
      },
    ];
  });
  return cards.length === 0 ? null : { title: "Tonight's numbers", cards };
}

/**
 * The pair who met most tonight (at least twice), the closest of them: two people met in a session
 * when both were placed there apart, so teammates never meet.
 */
function rivalryOf(tonight: ShowRow[]) {
  const pairs = new Map<string, { a: ShowRow; b: ShowRow; wa: number; wb: number }>();
  const sessions = new Map<string, ShowRow[]>();
  for (const r of tonight)
    if (r.rank !== null) sessions.set(r.session_id, [...(sessions.get(r.session_id) ?? []), r]);
  for (const rows of sessions.values())
    for (const a of rows)
      for (const b of rows) {
        if (a.user_id >= b.user_id || a.rank === b.rank) continue;
        const key = `${a.user_id}|${b.user_id}`;
        const p = pairs.get(key) ?? { a, b, wa: 0, wb: 0 };
        if ((a.rank as number) < (b.rank as number)) p.wa += 1;
        else p.wb += 1;
        pairs.set(key, p);
      }
  const met = [...pairs.values()]
    .map((p) => {
      const [first, second] =
        p.wb > p.wa || (p.wb === p.wa && p.b.name < p.a.name)
          ? [
              { r: p.b, w: p.wb },
              { r: p.a, w: p.wa },
            ]
          : [
              { r: p.a, w: p.wa },
              { r: p.b, w: p.wb },
            ];
      return { first, second, played: p.wa + p.wb };
    })
    .filter((p) => p.played >= 2)
    .sort(
      (x, y) =>
        y.played - x.played ||
        x.first.w - x.second.w - (y.first.w - y.second.w) ||
        x.first.r.name.localeCompare(y.first.r.name) ||
        x.second.r.name.localeCompare(y.second.r.name),
    );
  const top = met[0];
  if (top === undefined) return null;
  return {
    title: "Rivalry",
    a: { ...who(top.first.r.name), wins: top.first.w },
    b: { ...who(top.second.r.name), wins: top.second.w },
    played: top.played,
    text: `${String(top.first.w)}–${String(top.second.w)} tonight`,
  };
}

/** Who climbed most in the standings since the evening began, of tonight's players. */
function climberOf(x: ShowInput, tonight: ShowRow[]) {
  const ids = new Set(tonight.map((r) => r.user_id));
  const moved = x.standings.flatMap((s) => {
    const was = x.before.find((b) => b.user_id === s.user_id);
    return ids.has(s.user_id) && was !== undefined && was.rank > s.rank
      ? [{ s, before: was.rank, delta: was.rank - s.rank }]
      : [];
  });
  const top = moved.sort((a, b) => b.delta - a.delta || a.s.rank - b.s.rank)[0];
  if (top === undefined) return null;
  return {
    title: "Biggest climber",
    ...who(top.s.name),
    before: top.before,
    after: top.s.rank,
    delta: top.delta,
    points: top.s.points,
    text: `${place(top.before)} → ${place(top.s.rank)} tonight`,
  };
}

/** A session's sides by place: a team once, by its side's name. */
function sidesOf(rows: ShowRow[]) {
  const seen = new Set<string>();
  return rows
    .filter((r) => r.rank !== null)
    .sort((a, b) => (a.rank as number) - (b.rank as number))
    .filter((r) => {
      const key = `${String(r.rank)}|${r.side_name}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

const awardLines = (rows: ShowRow[]) =>
  rows.flatMap((r) => r.awards.map((a) => ({ row: r, award: a })));

/** The latest session of the evening that is not the final (the champion's moment has that). */
function recapOf(tonight: ShowRow[]) {
  const last = tonight.filter((r) => !r.is_final).at(-1);
  if (last === undefined) return null;
  const rows = tonight.filter((r) => r.session_id === last.session_id);
  const sides = sidesOf(rows);
  const stat = bestStat(rows);
  return {
    title: "Recap",
    session: { id: last.session_id, name: last.session },
    winner: sides[0]?.rank === 1 ? sides[0].side_name : null,
    podium: sides.slice(0, 3).map((r) => ({
      place: place(r.rank as number),
      rank: r.rank as number,
      ...who(r.side_name),
      points: r.points,
    })),
    awards: awardLines(rows).map(({ row, award }) => ({
      text: `${award.name} · ${row.name} +${String(award.points)}`,
    })),
    stat:
      stat === null
        ? null
        : { text: `${stat.short}: ${stat.row.name} · ${String(stat.value)}`, kind: stat.stat, name: stat.row.name, value: stat.value }, // prettier-ignore
  };
}

/** The evening's moments, newest session first: each winner, award and best stat. */
function momentsOf(tonight: ShowRow[], photo: string | null) {
  const ids = [...new Set(tonight.map((r) => r.session_id))].reverse();
  const moments = ids
    .flatMap((id) => {
      const rows = tonight.filter((r) => r.session_id === id);
      const kicker = (rows[0] as ShowRow).session;
      const winner = sidesOf(rows).find((r) => r.rank === 1);
      const stat = bestStat(rows);
      return [
        ...(winner === undefined
          ? []
          : [{ kind: "winner", kicker, headline: `${winner.side_name} takes 1st`, ...who(winner.side_name) }]), // prettier-ignore
        ...awardLines(rows).map(({ row, award }) => ({
          kind: "award",
          kicker,
          headline: `${award.name} +${String(award.points)}`,
          ...who(row.name),
        })),
        ...(stat === null
          ? []
          : [{ kind: "stat", stat: stat.stat, value: stat.value, kicker, headline: `${String(stat.value)} ${stat.stat}`, ...who(stat.row.name) }]), // prettier-ignore
      ];
    })
    .slice(0, MOMENTS);
  return moments.length === 0 ? null : { title: "Best moments", photo_url: photo, moments };
}

export function showOf(x: ShowInput) {
  const tonight = x.rows.filter((r) => Date.parse(r.starts_at) >= x.since);
  if (tonight.length === 0)
    return {
      spotlights: null,
      stat_highlights: null,
      rivalry: null,
      climber: null,
      recap: null,
      best_moments: null,
    };
  return {
    spotlights: spotlightsOf(x, tonight),
    stat_highlights: statHighlightsOf(tonight),
    rivalry: rivalryOf(tonight),
    climber: climberOf(x, tonight),
    recap: recapOf(tonight),
    best_moments: momentsOf(tonight, x.momentPhoto),
  };
}
