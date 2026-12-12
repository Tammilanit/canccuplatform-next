/**
 * Each tournament phase's view as the `tournament` template draws it on the whole stage (#948;
 * plan-screen-phases.svg, sheets 24 and 27): the read's fields with what a template cannot work
 * out added. A template cannot compare, count or size, so bars come as 5 % steps and states as
 * words, each a class the look draws (tourney.css; a class keeps only a-z, 0-9 and hyphens).
 */
import type { TourneyFeed } from "./tourney.js";
import type { ZoneFacts } from "./widgets.js";
import { qrImage, textOf } from "./widgets.js";
import { WINDOW, windowHead, windowOwn } from "./tourney-window.js";

type Data = Record<string, unknown>;

/** What each phase says above its title. */
const KICKERS: Record<string, string> = {
  last_call: "Last call",
  lobby: "Lobby open",
  teams: "The teams",
  called: "Match called",
  live: "Live",
  scoring: "Match over",
  reveal: "Results",
  race: "Race to the final",
  finalists: "Finalist",
  champion: "Champion",
};

const STEPS = 20;
/** A share in 5 % steps, 0–20: a bar's width as a class. */
const step = (part: number, whole: number) =>
  whole > 0 ? Math.max(0, Math.min(STEPS, Math.round((STEPS * part) / whole))) : 0;
const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);
const num = (v: unknown, or = 0) => (typeof v === "number" ? v : or);
const ORDINAL = ["", "1st", "2nd", "3rd"];
const place = (n: number) => ORDINAL[n] ?? `${String(n)}th`;
const initial = (name: unknown) =>
  Array.from(typeof name === "string" ? name.trim() : "")[0]?.toUpperCase() ?? "?";
/** The teams' colours, in turn (sheet plan-screen-phases, 2): cyan, pink, gold, green. */
const colored = (teams: Data[]) => teams.map((t, i) => ({ ...t, color: (i % 4) + 1 }));

/** A card's badges as a screen draws them: one row, so the first three (sheet 08). */
export const cardOf = (c: unknown): Data => {
  const card = (c ?? {}) as Data;
  return { ...card, badges: list(card.badges).slice(0, 3) };
};

/** A bracket's matches by round, a column each, the winner marked (a template cannot compare). */
export function rounds(matches: Data[]): Data[] {
  const by = new Map<number, Data[]>();
  for (const m of matches) {
    const winner = m.winner;
    // A word, not a boolean: it goes into a class (tourney.css), and a class drops booleans.
    const won = (t: Data) => (winner == null ? "open" : t.name === winner ? "won" : "lost");
    const teams = list(m.teams).map((t) => ({ ...t, won: won(t) }));
    const n = typeof m.round === "number" ? m.round : 1;
    by.set(n, [...(by.get(n) ?? []), { ...m, teams }]);
  }
  return [...by].map(([number, ms]) => ({ number, label: `Round ${String(number)}`, matches: ms }));
}

/** The live bracket: the rounds stepped, the final apart as its own card (best of, its time). */
function bracket(fields: Data, facts: ZoneFacts): Data {
  const [round, count] = [num(fields.round, 1), num(fields.rounds, 1)];
  const ms = list(fields.matches);
  const done = ms.filter((m) => m.state === "scored").length;
  let columns = rounds(ms);
  const given = (fields.final ?? null) as Data | null;
  let final: Data | null = null;
  if (given !== null && count > 1) {
    const last = columns.find((c) => c.number === count);
    columns = columns.filter((c) => c.number !== count);
    const at = typeof given.at === "string" ? textOf(given.at, facts) : null;
    final = { ...given, at_text: at, teams: list(list(last?.matches)[0]?.teams) };
  }
  return {
    bracket: true,
    columns,
    final,
    steps: Array.from({ length: count }, (_, i) => ({
      state: i + 1 < round ? "done" : i + 1 === round ? "now" : "next",
    })),
    done_text: `${String(done)} of ${String(ms.length)} matches done`,
  };
}

/** The race: each bar in steps of the leader's points, the cut's label and who is closest. */
function race(fields: Data): Data {
  const rows = list(fields.rows);
  const top = Math.max(1, ...rows.map((r) => num(r.points)));
  const size = num(fields.final_size, 0);
  let out = 0;
  const drawn = rows.map((r) => ({
    ...r,
    initial: initial(r.name),
    bar: Math.max(1, step(num(r.points), top)),
    // `cut`: the first row out, under the line (the look draws the line, tourney.css).
    zone: r.in_final === true ? "in" : out++ === 0 ? "cut" : "out",
  }));
  const next = rows.find((r) => r.in_final !== true && typeof r.points_to_cut === "number");
  const n = num(next?.points_to_cut);
  return {
    rows: drawn,
    cut_label: `The cut · top ${String(size)}`,
    callout:
      next === undefined
        ? null
        : `${String(next.name)} needs ${String(n)} point${n === 1 ? "" : "s"} to take ${place(size)}`,
  };
}

/** The reveal: the winner, the score and where it goes on, the MVP, how the standings moved. */
function reveal(fields: Data): Data {
  const score = (fields.score ?? null) as Data | null;
  const parts = [
    score === null ? null : `${String(score.winner)} to ${String(score.other)}`,
    typeof fields.advances_to === "string" ? `into ${fields.advances_to}` : null,
  ].filter((p) => p !== null);
  const moves = list(fields.moves)
    .slice(0, 3)
    .map((m) => {
      const [before, after] = [m.before, num(m.after)];
      const delta = typeof before === "number" && before !== after ? Math.abs(before - after) : null; // prettier-ignore
      return {
        ...m,
        before_text: typeof before === "number" ? place(before) : null,
        after_text: place(after),
        delta,
      };
    });
  return {
    winner: list(fields.results)[0] ?? null,
    line: parts.length > 0 ? parts.join(" · ") : null,
    mvp: list(fields.awards)[0] ?? null,
    moves,
    // The standings card once, the moves in it: a section over a list repeats its whole body.
    moved: moves.length > 0 ? true : null,
  };
}

/** Only the tournament's own footage files: a screen never plays an address a feed names. */
const FOOTAGE_URL = /^\/api\/tournament\/footage\/[A-Za-z0-9_-]+\/file$/;

/**
 * The people's approved photo or clip under the scores (#951): what the player draws behind the
 * template (a template holds no `video`), and who sent it, for the template's line.
 */
export function footageOf(v: unknown): { media: Data; by: string } | null {
  const f = (v ?? {}) as Data;
  if (
    (f.kind !== "photo" && f.kind !== "clip") ||
    typeof f.url !== "string" ||
    !FOOTAGE_URL.test(f.url)
  )
    return null;
  const tagged = (Array.isArray(f.tagged) ? (f.tagged as unknown[]) : []).filter(
    (t): t is string => typeof t === "string" && t !== "",
  );
  const head = tagged.length > 1 ? tagged.slice(0, -1).join(", ") : (tagged[0] ?? "");
  const tail = tagged.length > 1 ? ` and ${tagged[tagged.length - 1] ?? ""}` : "";
  const with_ = tagged.length === 0 ? "" : `, with ${head}${tail}`;
  const volume = typeof f.volume === "number" ? Math.max(0, Math.min(1, f.volume)) : 0;
  return {
    media: { kind: f.kind, url: f.url, muted: f.muted !== false || volume === 0, volume },
    // The footage card's credit (r2-07): what it is and who sent it.
    by: `${f.kind === "clip" ? "Clip" : "Photo"} sent by ${typeof f.name === "string" && f.name !== "" ? f.name : "someone taking part"}${with_}`,
  };
}

/** The slot an item of the live cycle shows in: the read's, else none (never shown). */
function slotOf(v: unknown): { since: string | null; until: string | null } {
  const f = (v ?? {}) as Data;
  const at = (x: unknown) => (typeof x === "string" && Number.isFinite(Date.parse(x)) ? x : null);
  return { since: at(f.since), until: at(f.until) };
}

/**
 * The media the player draws: behind the scores, or in the live cycle's footage page while it has
 * one (a called match breaking in has none). The page holds a few seconds, so its clip stays muted
 * rather than sound under the other pages.
 */
function phaseFootage(kind: string, own: Data, shot: ReturnType<typeof footageOf>): Data {
  if (shot === null) return { footage: null };
  if (kind !== "live") return { footage: shot.media };
  const paged = list(own.cycle).some((p) => p.kind === "footage");
  return { footage: paged ? { ...shot.media, muted: true, volume: 0 } : null };
}

/** The phase's fields as the `tournament` template reads them: its own section, by kind. */
export function phaseView(phase: NonNullable<TourneyFeed["phase"]>, facts: ZoneFacts): Data {
  const { kind, hype, session, ...rest } = phase;
  const fields: Data = rest;
  delete fields.purpose;
  const own: Data = { ...fields };
  const shot = kind === "scoring" || kind === "live" ? footageOf(fields.footage) : null;
  // A page of the live cycle (q7), tourney-window.ts: its credit and its slot, when the player
  // shows it (tourney-motion.ts). While the evening's footage rotates the page keeps its turn,
  // item or not, so the cycle's clock stays the same from one slot to the next.
  if (kind === "live") own.footage = shot !== null ? { by: shot.by, ...slotOf(fields.footage) } : fields.footage_rotates === true ? { by: null, since: null, until: null } : null; // prettier-ignore
  delete own.footage_rotates;
  if (kind === "live" && fields.mode === "bracket") Object.assign(own, bracket(fields, facts));
  if (kind === "live" && fields.mode !== "bracket") {
    own.match_mode = true;
    // Its own name: a side has no `room`, and a template looks a missing field up outside it.
    [own.lobby_room, own.room] = [fields.room, undefined];
    const match = (fields.match ?? null) as Data | null;
    if (match !== null) own.match = { ...match, sides: colored(list(match.sides)) };
  }
  if (kind === "race") Object.assign(own, race(fields));
  if (kind === "reveal") Object.assign(own, reveal(fields));
  if (kind === "teams") own.teams = colored(list(fields.teams));
  if (kind === "called")
    own.matches = list(fields.matches).map((m) => ({ ...m, teams: colored(list(m.teams)) }));
  if (kind === "last_call") {
    const places = num(fields.places);
    own.bar = places > 0 ? step(num(fields.registered_count), places) : null;
  }
  if (kind === "lobby") {
    const [here, away] = [list(fields.present).length, list(fields.missing).length];
    own.here = here + away > 0 ? { count: here, of: here + away } : null;
    own.bar = here + away > 0 ? step(here, here + away) : null;
    own.signed_up = here + away > 0 ? null : { count: list(fields.registered).length };
    own.waiting = away > 0 ? { count: away } : null;
    // The teams are made at the session's start: the look counts down to it (widget.ts, chip).
    own.teams_at = typeof session.starts_at === "string" ? session.starts_at : null;
  }
  if (kind === "scoring") {
    own.matches = list(fields.matches).map((m) => ({
      text: list(m.sides)
        .map((s) => String(s.name))
        .join(" vs "),
      state: m.state,
    }));
    // The standings beside the matches being scored (plan-screen-phases.svg, 4).
    const rows = list(facts.tourney?.leaderboard?.rows).slice(0, 5);
    own.board = rows.length > 0 ? { rows } : null;
    own.footage = shot === null ? null : { by: shot.by };
  }
  if (kind === "finalists") {
    const cards = list(fields.cards);
    const names = cards.map((c) => String(c.name));
    own.cards = cards.map((c, i) => ({
      ...cardOf(c),
      index: i + 1,
      of: cards.length,
      next: i + 1 < names.length ? names.slice(i + 1).join(", ") : null,
    }));
  }
  if (kind === "champion" && fields.card != null) {
    // The Winner photo the crew took wins over the card's own; the template reads the card's.
    const card = cardOf(fields.card);
    own.card = { ...card, photo_url: fields.photo_url ?? card.photo_url ?? null };
  }
  // After Announce: who is not in voice yet, and the room to join (U22).
  const away = list(fields.not_in_voice);
  own.voice = away.length > 0 ? { people: away } : null;
  const join = typeof fields.join_path === "string" ? facts.origin + fields.join_path : null;
  const game = (session.game ?? {}) as Data;
  // The window's phases as the redesigned frames draw them (#1089, tourney-window.ts).
  const window = windowOwn(kind, fields, own, session, facts);
  if (window !== null) Object.assign(own, window);
  return {
    ...phaseFootage(kind, own, shot),
    ...(WINDOW.has(kind) ? windowHead(session) : {}),
    // The head's time top right (r2-04, 05): drawn beside the chip, outside the kind's own part.
    head_when: window?.head_when ?? null,
    kind,
    // The kind as a class part: a class keeps only a-z, 0-9 and hyphens of a value (tree.ts).
    look: kind.replace("_", "-"),
    hype,
    kicker: KICKERS[kind] ?? "",
    title: session.name,
    game_name: game.name ?? null,
    session,
    [kind]: own,
    // "or the hub: Play" under it (r2-02): the hub's tab for the tournament (its pages/kit.ts nav).
    qr: join === null ? null : { url: join, label: "Scan to sign up", image_url: qrImage(join), hub: "Play" }, // prettier-ignore
  };
}
