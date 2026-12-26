/**
 * The player card's data (mockup 08 part 3, D24): the badges computed from results, the season
 * points and the best result. One function, so the organiser's finalists, the champions hero and the
 * finalist feed (`finalist_cards`, #948) show the same card. The MVP and best-play badges join when
 * awards exist (#128); the motto is a profile field that does not exist yet and has no slot here.
 */
import type { SqlClient } from "@lanstage/kit";
import { standingsOf } from "./points.js";
import { place } from "./screen-extras.js";

/** A badge as parts a screen words in its language (#1606): its kind and its count. */
export interface Badge {
  kind: "podium" | "first_win" | "streak";
  n: number;
}

export interface PlayerCard {
  user_id: string | null;
  name: string;
  badges: string[];
  /** The badges' parts, one per English text of `badges`, in the same order. */
  marks: Badge[];
  /** The player's motto; no profile field feeds it yet, so the card leaves the slot out. */
  motto?: string;
  points: number;
  best: { place: number; session: string } | null;
}

interface Result {
  rank: number | null;
  session: string;
  starts_at: string;
}

/** The longest run of first places across the sessions the person played, in time order. */
function streak(results: Result[]): number {
  let best = 0;
  let run = 0;
  for (const r of results) {
    run = r.rank === 1 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** A badge's English: "Podium", "Podium ×2", "First win", "Win streak ×3". */
function badgeText({ kind, n }: Badge): string {
  if (kind === "first_win") return "First win";
  if (kind === "streak") return `Win streak ×${String(n)}`;
  return n > 1 ? `Podium ×${String(n)}` : "Podium";
}

/** Pure: a person's card from their standing and their results (any order). */
export function cardOf(
  who: { user_id: string | null; name: string },
  standing: { points: number; rank: number } | null,
  results: Result[],
): PlayerCard {
  const played = [...results].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const podiums = played.filter((r) => r.rank !== null && r.rank <= 3).length;
  const wins = played.filter((r) => r.rank === 1).length;
  const run = streak(played);
  const ranked = played.filter((r) => r.rank !== null);
  const top = ranked.reduce<Result | undefined>(
    (b, r) => (b === undefined || (r.rank as number) < (b.rank as number) ? r : b),
    undefined,
  );
  const marks: Badge[] = [
    ...(podiums > 0 ? [{ kind: "podium" as const, n: podiums }] : []),
    ...(wins > 0 ? [{ kind: "first_win" as const, n: wins }] : []),
    ...(run > 1 ? [{ kind: "streak" as const, n: run }] : []),
  ];
  return {
    user_id: who.user_id,
    name: who.name,
    badges: marks.map(badgeText),
    marks,
    points: standing?.points ?? 0,
    best: top === undefined ? null : { place: top.rank as number, session: top.session },
  };
}

/** The cards of these people in a tournament, in the order given. */
export async function playerCards(
  c: SqlClient,
  tournamentId: string,
  people: { user_id: string | null; name: string }[],
): Promise<PlayerCard[]> {
  const standing = new Map(
    (await standingsOf(c, tournamentId)).flatMap((r) =>
      r.person.user_id === null ? [] : [[r.person.user_id, r] as const],
    ),
  );
  const { rows } = await c.query(
    `SELECT p.user_id, p.rank, s.game_name, s.label, s.starts_at FROM tournament_points p
     JOIN tournament_sessions s ON s.tenant_id = p.tenant_id AND s.id = p.session_id
     WHERE s.tournament_id = $1 AND s.status = 'finished' AND p.user_id = ANY($2::text[])`,
    [tournamentId, people.flatMap((p) => (p.user_id === null ? [] : [p.user_id]))],
  );
  const byUser = new Map<string, Result[]>();
  for (const r of rows as {
    user_id: string;
    rank: number | null;
    game_name: string;
    label: string;
    starts_at: Date | string;
  }[])
    byUser.set(r.user_id, [
      ...(byUser.get(r.user_id) ?? []),
      {
        rank: r.rank,
        session: r.label === "" ? r.game_name : `${r.game_name} ${r.label}`,
        starts_at: new Date(r.starts_at).toISOString(),
      },
    ]);
  return people.map((p) => {
    const s = p.user_id === null ? undefined : standing.get(p.user_id);
    return cardOf(
      p,
      s === undefined ? null : { points: s.points, rank: s.rank },
      p.user_id === null ? [] : (byUser.get(p.user_id) ?? []),
    );
  });
}

/**
 * A card as the screens draw it (contracts/tournament.md, The screens' read): each badge and the
 * best place in English and in parts a screen words in its language (#1606).
 */
export function cardView(card: PlayerCard, photoUrl: string | null) {
  return {
    name: card.name,
    initial: Array.from(card.name.trim())[0]?.toUpperCase() ?? "?",
    badges: card.marks.map((m) => ({ text: badgeText(m), kind: m.kind, n: m.n })),
    points: card.points,
    best: card.best === null ? null : { place: place(card.best.place), rank: card.best.place, session: card.best.session }, // prettier-ignore
    photo_url: photoUrl,
  };
}
