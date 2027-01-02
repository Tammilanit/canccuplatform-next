/**
 * Finals' news cards (#1723; contracts/screen.md, Finals cards; the drawings card-new-season,
 * card-teams, card-result, card-round-done, card-finalists and card-final-game): Moments' claim
 * names the news (`news`, `season`, for a result its `round` and `match`), and Screen fills the
 * card from its own read of the bot at each compose, so a card shows the teams as they are now
 * and goes the moment it is no longer true (another season, an undone result, Finals off).
 *
 * Like the small box, it copies only what the hall may see, field by field: team names, the
 * drawn players' names, the app's round names and counts.
 */
import type { FinalsMatch, FinalsRead, FinalsRound, RoundKind } from "./finals.js";
import { isSeries, kindOf, markOf, team } from "./finals.js";
import { roundName, teamName } from "./finals-view.js";
import type { Say } from "./words.js";

type View = Record<string, unknown>;
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

const done = (m: FinalsMatch): boolean => m.status === "done" && m.result !== null;
const named = (r: FinalsRead, id: string, say: Say): string => teamName(team(r, id, "play"), say);
// A no-break space before the dot: a name that wraps takes the dot with the name before it.
const players = (r: FinalsRead, id: string): string =>
  (r.teams.find((t) => t.id === id)?.players ?? []).join("\u00a0· ");
const row = (r: FinalsRead, id: string, say: Say) => ({ name: named(r, id, say), players_text: players(r, id) }); // prettier-ignore

/** "the semi-final", "the final", else the round as the app names it, in the event's words. */
function toRound(round: FinalsRound | undefined, kind: RoundKind, say: Say): string {
  if (kind === "semi") return say("finals.card.the_semi");
  if (kind === "final") return say("finals.card.the_final");
  return roundName(round?.name ?? "", say);
}

/** A match's number across the season's rounds, a series counting once (as the small box's). */
function numberOf(r: FinalsRead, round: FinalsRound, slot: number): number {
  const before = r.rounds.filter((x) => x.round < round.round).reduce((n, x) => n + new Set(x.matches.map((m) => m.slot)).size, 0); // prettier-ignore
  const slots = [...new Set(round.matches.map((m) => m.slot))].sort((a, b) => a - b);
  return before + slots.indexOf(slot) + 1;
}

/** Where a match's winner goes: the round of its first place's target. */
function winnerTo(r: FinalsRead, m: FinalsMatch, say: Say): string | null {
  const to = (m.targets ?? []).find((t) => t.place === 1);
  const round = r.rounds.find((x) => x.round === to?.round);
  return round === undefined ? null : toRound(round, kindOf(r, round), say);
}

function matchesOf(r: FinalsRead, round: FinalsRound, say: Say, note: boolean): View[] {
  const slots = [...new Set(round.matches.map((m) => m.slot))].sort((a, b) => a - b);
  return slots.map((slot) => {
    const m = round.matches.filter((x) => x.slot === slot).at(-1) as FinalsMatch;
    const to = note ? winnerTo(r, m, say) : null;
    return {
      label: say("finals.match", { n: numberOf(r, round, slot) }),
      note: to === null ? null : say("finals.card.winner_to", { round: to }),
      teams: m.teams.map((id) => row(r, id, say)),
    };
  });
}

function open(r: FinalsRead, say: Say): View | null {
  const s = r.season;
  if (s.state !== "register") return null;
  const capacity = Math.max(0, s.capacity);
  return {
    title: s.name,
    signed_up: String(s.signed_up),
    capacity: String(capacity),
    // The bar's gold part in tenths: a template has no arithmetic.
    level: String(capacity === 0 ? 0 : Math.min(10, Math.round((10 * s.signed_up) / capacity))),
    places_text: say("finals.places_left", { n: Math.max(0, capacity - s.signed_up) }),
  };
}

function drawn(r: FinalsRead, say: Say): View | null {
  const first = r.rounds.find((x) => x.matches.length > 0);
  if (r.season.state !== "active" || first === undefined) return null;
  return {
    title: say("finals.card.drawn"),
    matches: matchesOf(r, first, say, !isSeries(r, first)),
    left_out: (r.left_out ?? 0) > 0 ? say("finals.card.left_out") : null,
  };
}

function series(r: FinalsRead, round: FinalsRound, say: Say): View {
  const games = round.matches.filter((m) => m.slot === (round.matches[0]?.slot ?? 1));
  const ids = games.at(-1)?.teams ?? [];
  const wins = (id: string) => games.filter((g) => g.result?.[0] === id).length;
  const final = kindOf(r, round) === "final";
  const over = final ? r.season.state === "finished" && r.champions !== null : r.live_round !== null && r.live_round > round.round; // prettier-ignore
  const best = [...ids].sort((a, b) => wins(b) - wins(a))[0] ?? "";
  const next = games.filter(done).length + 1;
  const tied = ids.length === 2 && wins(ids[0] ?? "") === wins(ids[1] ?? "") && next === 3;
  const sub = over
    ? say(final ? "finals.card.wins_final" : "finals.card.goes_through", { team: named(r, best, say) }) // prettier-ignore
    : say(tied ? "finals.card.decides" : "finals.card.next_game", { n: next });
  return {
    title: roundName(round.name, say),
    sub,
    teams: ids.map((id) => ({ ...row(r, id, say), wins: String(wins(id)) })),
  };
}

function result(r: FinalsRead, round: FinalsRound, m: FinalsMatch, say: Say): View {
  const win = m.result?.[0] ?? "";
  const mark = markOf(m, win);
  const to = winnerTo(r, m, say);
  const others = m.teams.filter((id) => id !== win);
  const also = (which: "through" | "again") => others.filter((id) => markOf(m, id) === which).map((id) => named(r, id, say)); // prettier-ignore
  const through = also("through");
  const again = also("again");
  const open = [...new Set(round.matches.filter((x) => !done(x)).map((x) => x.slot))].map((slot) => say("finals.match", { n: numberOf(r, round, slot) })); // prettier-ignore
  return {
    label: say("finals.match", { n: numberOf(r, round, m.slot) }),
    round: roundName(round.name, say),
    winner: { name: say("finals.card.wins", { team: named(r, win, say) }), players_text: players(r, win) }, // prettier-ignore
    where: to === null ? null : say(mark === "again" ? "finals.card.again_in" : "finals.card.through_to", { round: to }), // prettier-ignore
    also:
      through.length > 0
        ? say("finals.card.also_through", { teams: through.join(", ") })
        : again.length > 0 ? say("finals.card.also_again", { teams: again.join(", ") }) : null, // prettier-ignore
    still: open.length === 0 ? null : say(open.length === 1 ? "finals.card.still_one" : "finals.card.still_many", { matches: open.join(", ") }), // prettier-ignore
  };
}

function roundDone(
  r: FinalsRead,
  round: FinalsRound,
  next: FinalsRound | undefined,
  say: Say,
): View {
  // prettier-ignore
  const slots = [...new Set(round.matches.map((m) => m.slot))].sort((a, b) => a - b);
  const results = slots.map((slot) => {
    const m = round.matches.find((x) => x.slot === slot) as FinalsMatch;
    return {
      label: say("finals.match", { n: numberOf(r, round, slot) }),
      teams: (m.result ?? [])
        .concat(m.teams.filter((id) => !(m.result ?? []).includes(id)))
        .map((id) => ({
          name: named(r, id, say),
          mark: markOf(m, id),
          mark_text: m.result?.[0] === id ? say("finals.win") : null,
        })),
    };
  });
  const to = next?.matches[0] === undefined ? null : winnerTo(r, next.matches[0], say);
  return {
    done: say("finals.card.done", { round: roundName(round.name, say) }),
    legend: { gold: say("finals.legend_gold"), white: say("finals.legend_white") },
    results,
    next: next === undefined ? null : say("finals.card.next", { round: roundName(next.name, say) }),
    next_note: to === null ? null : say("finals.card.winners_to", { round: to }),
    matches: next === undefined ? [] : matchesOf(r, next, say, false),
  };
}

const chipOf = (r: FinalsRead, round: FinalsRound | undefined, say: Say): string => {
  if (round === undefined) return say("finals.card.new_result");
  const kind = kindOf(r, round);
  return kind === "final" ? say("chips.finals.final") : kind === "semi" ? say("chips.finals.semi") : say("chips.finals.round", { n: round.round }); // prettier-ignore
};

/** The card's view-model for the claim's content, or null while it is not true (no card). */
export function finalsCard(
  read: FinalsRead | null | undefined,
  content: View,
  say: Say,
): View | null {
  if (read == null || text(content.season) === null || read.season.id !== content.season)
    return null;
  const base = { kicker: say("finals.kicker") };
  const none = { open: null, drawn: null, result: null, round_done: null, finalists: null, series: null }; // prettier-ignore
  if (content.news === "open") {
    const v = open(read, say);
    return v === null ? null : { ...base, ...none, kind: "open", chip: say("finals.card.signup_open"), open: v }; // prettier-ignore
  }
  if (content.news === "drawn") {
    const v = drawn(read, say);
    return v === null ? null : { ...base, ...none, kind: "drawn", chip: chipOf(read, read.rounds.find((x) => x.matches.length > 0), say), drawn: v }; // prettier-ignore
  }
  if (content.news !== "result") return null;
  const round = read.rounds.find((x) => x.round === content.round) ?? read.rounds.find((x) => x.matches.some((m) => m.id === content.match)); // prettier-ignore
  const m = round?.matches.find((x) => x.id === content.match);
  // Undone (the match open again) or gone (its round made again): no longer true.
  if (round === undefined || m === undefined || !done(m) || read.season.state === "cancelled") return null; // prettier-ignore
  if (isSeries(read, round)) return { ...base, ...none, kind: "series", chip: chipOf(read, round, say), series: series(read, round, say) }; // prettier-ignore
  if (!round.matches.every(done)) return { ...base, ...none, kind: "result", chip: say("finals.card.new_result"), result: result(read, round, m, say) }; // prettier-ignore
  const next = read.rounds.find((x) => x.round === read.live_round);
  if (next !== undefined && kindOf(read, next) === "final") {
    const ids = next.matches[0]?.teams ?? [];
    return { ...base, ...none, kind: "finalists", chip: say("finals.card.semi_done"), finalists: { title: say("finals.card.finalists"), sub: say("finals.card.first_to_two"), teams: ids.map((id) => row(read, id, say)) } }; // prettier-ignore
  }
  return { ...base, ...none, kind: "round_done", chip: chipOf(read, next, say), round_done: roundDone(read, round, next, say) }; // prettier-ignore
}
