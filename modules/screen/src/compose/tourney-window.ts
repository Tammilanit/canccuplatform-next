/**
 * The tournament's window as the redesigned frames draw it (#1089; ~/handover s1-redesign,
 * FINAL.md): the head every phase shares (the phase as a chip, the cup and the session's place in
 * it, the game or session name biggest, "Starts 23:00 · in 04:47" with the absolute time first)
 * and each phase's own words. A template cannot compare, count or format a time, so the words come
 * ready here; the countdowns are `<time>` targets the player counts (widget.ts).
 */
import type { ZoneFacts } from "./widgets.js";
import { textOf } from "./widgets.js";

type Data = Record<string, unknown>;
const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
/** A time of the read as the clock says it; null for none or one that is not a time. */
const at = (v: unknown, facts: ZoneFacts): string | null => {
  const iso = str(v);
  return iso === null || !Number.isFinite(Date.parse(iso)) ? null : textOf(iso, facts);
};
/** A place: "21st", "12th", "103rd". */
export const place = (n: number) => {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${String(n)}${tail}`;
};
const initial = (name: unknown) =>
  Array.from(typeof name === "string" ? name.trim() : "")[0]?.toUpperCase() ?? "?";

/** The window's phases; after them the reveal and the race draw their own frames (#1088 T3). */
export const WINDOW = new Set(["last_call", "lobby", "teams", "called", "live", "scoring"]);
/** Places drawn one slot each up to this many; a bigger session gets the bar. */
const SLOTS_MAX = 40;
/** Two called matches share a frame (decision q4 A); three or more alternate. */
const PER_FRAME = 2;
/**
 * The live cycle's pages in order, each with its hold (06a–d, decision q5 A), and the evening's
 * footage going around them (decision q7).
 */
export const CYCLE = ["now", "bracket", "race", "footage", "next"] as const;

/** "Solo heat" or "2v2 bracket": the session's format in two words. */
function formatOf(session: Data): string {
  const size = num(session.team_size) ?? 1;
  const bracket = session.template === "single_elimination" || session.template === "double_elimination"; // prettier-ignore
  const who = size === 1 ? "Solo" : `${String(size)}v${String(size)}`;
  return `${who} ${bracket ? "bracket" : session.template === "heat" || size === 1 ? "heat" : "match"}`; // prettier-ignore
}

/** A time of day, with its weekday when it is not today (next up's "Sat 13:00"). */
export function whenText(iso: string, facts: ZoneFacts): string {
  const day = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone: facts.timeZone }).format(d);
  const time = textOf(iso, facts) ?? "";
  if (day(new Date(iso)) === day(facts.now)) return time;
  const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: facts.timeZone }).format(new Date(iso)); // prettier-ignore
  return `${weekday} ${time}`;
}

/** The head every window phase shares: chip, the cup line, the heading. */
export function windowHead(session: Data): Data {
  const cup = str((session.tournament as Data | undefined)?.name);
  const [n, of] = [num(session.number), num(session.of)];
  const parts = [
    cup,
    n !== null && of !== null ? `Session ${String(n)} of ${String(of)}` : null,
    formatOf(session),
  ].filter((p) => p !== null);
  return { over_text: parts.join(" · "), heading: str(session.name) ?? "" };
}

/** "Solo heat · up to 16 players · starts 23:00", with the place only when the session has one. */
function lineOf(session: Data, facts: ZoneFacts): string {
  const places = num(session.places);
  const starts = str(session.starts_at);
  return [
    formatOf(session),
    places === null ? null : `up to ${String(places)} players`,
    starts === null ? null : `starts ${at(starts, facts) ?? ""}`,
    str(session.place),
  ]
    .filter((p) => p !== null)
    .join(" · ");
}

/** "cup points: 1st 3 · 2nd 2 · took part 1". */
export function pointsText(v: unknown, sign = ""): string | null {
  const p: Data = typeof v === "object" && v !== null ? (v as Data) : {};
  const ranks = Array.isArray(p.ranks) ? (p.ranks as unknown[]).filter((x): x is number => typeof x === "number") : []; // prettier-ignore
  if (ranks.length === 0) return null;
  const rest = num(p.rest);
  const shown = ranks.slice(0, 3).map((r, i) => `${place(i + 1)} ${sign}${String(r)}`);
  return [...shown, ...(rest === null || rest === 0 ? [] : [`took part ${sign}${String(rest)}`])].join(" · "); // prettier-ignore
}

function lastCall(fields: Data, session: Data, facts: ZoneFacts): Data {
  const places = num(fields.places);
  const count = num(fields.registered_count) ?? 0;
  const closes = str(fields.closes_at);
  const names = list(fields.already_in);
  const more = num(fields.already_more) ?? 0;
  const shown = names.slice(0, 3).map((n) => String(n.name));
  const rest = names.length - shown.length + more;
  return {
    line: lineOf(session, facts),
    closes_text: at(closes, facts),
    slots:
      places === null || places > SLOTS_MAX
        ? null
        : Array.from({ length: places }, (_, i) => ({ state: i < count ? "filled" : "open" })),
    left_text: places === null ? null : `${String(Math.max(0, places - count))} places left of ${String(places)}`, // prettier-ignore
    already:
      names.length === 0
        ? null
        : { people: names.map((n) => ({ initial: initial(n.name) })), text: `${shown.join(", ")}${rest > 0 ? ` + ${String(rest)}` : ""}` }, // prettier-ignore
    points_text: pointsText(fields.points),
    everyone: everyoneOf(list(fields.everyone), places),
  };
}

/**
 * The smallest grid's cells (tourney-arc.css): eight rows of six at the type floor fit the final
 * stretch at 1080p in every demo theme, nine do not (#1286). Past it the last two cells say
 * "+ N more", as the fit rule never cuts a name it shows.
 */
const EVERYONE_CELLS = 48;

/**
 * Every name already in, for the final stretch's grid (#1184, r5-09c); `size` steps the grid down
 * as the list grows, so a big session still fits its half of the stage, and past the smallest
 * step's cells the grid ends with how many more.
 */
function everyoneOf(all: Data[], places: number | null): Data | null {
  if (all.length === 0) return null;
  const n = all.length;
  const shown = n <= EVERYONE_CELLS ? all : all.slice(0, EVERYONE_CELLS - 2);
  return {
    count: n,
    left_text: places === null ? null : `${String(Math.max(0, places - n))} places left of ${String(places)}`, // prettier-ignore
    size: n <= 9 ? "l" : n <= 24 ? "m" : "s",
    names: shown.map((p) => ({ name: String(p.name), initial: initial(p.name) })),
    more_text: shown.length < n ? `+ ${String(n - shown.length)} more` : null,
  };
}

function lobby(fields: Data, session: Data, facts: ZoneFacts): Data {
  const starts = str(session.starts_at);
  // Alphabetical, so a player finds their own name fast (r2 open question 1, A).
  const missing = [...list(fields.missing)].sort((a, b) =>
    String(a.name).localeCompare(String(b.name), "en", { sensitivity: "base" }),
  );
  return {
    missing,
    starts_text: at(starts, facts),
    // Solo has no teams to wait for (r2-03): no "Teams in …".
    teams_at: session.team_size === 1 ? null : starts,
  };
}

/** A team with its colour (1–6) and each member's standing and voice disc. */
function coloured(teams: Data[]): Data[] {
  return teams.map((t, i) => ({
    ...t,
    color: (i % 6) + 1,
    members: list(t.members).map((m) => ({
      ...m,
      // A word for the look's class: no bot word yet draws no disc.
      voice: m.voice === "in" || m.voice === "out" ? m.voice : "none",
    })),
  }));
}

/** "First match 23:20", or "Starts 23:24 · in 03:00" counted: the head's time, top right. */
function headWhen(label: string, v: unknown, facts: ZoneFacts, counted: boolean): Data | null {
  const text = at(v, facts);
  return text === null ? null : { label, text, at: counted ? str(v) : null };
}

/** The crew's how-to-join line as a step: the action up to its first " · " bold, the rest its detail. */
function joinStep(join: string): Data {
  const cut = join.indexOf(" · ");
  return cut === -1 ? { n: 2, text: join, hint: null } : { n: 2, text: join.slice(0, cut), hint: join.slice(cut + 3) }; // prettier-ignore
}

/**
 * Matches as frames of two (q4 A): each frame a page of the deck, dealt 10 s each. Step 3 says by
 * when while the planned start (`starts`) is ahead (05), else now: that turn is in
 * tourneyChangeAt (tourney.ts), so open screens get it.
 */
function called(matches: Data[], session: Data, starts: string | null, facts: ZoneFacts): Data {
  const game = str((session.game as Data | undefined)?.name) ?? "the game";
  const join = str(session.how_to_join);
  const ahead = starts !== null && Date.parse(starts) > facts.now.getTime();
  const all = matches.map((m) => ({ ...m, teams: coloured(list(m.teams)) }));
  const frames: Data[] = [];
  for (let i = 0; i < all.length; i += PER_FRAME) frames.push({ matches: all.slice(i, i + PER_FRAME) }); // prettier-ignore
  return {
    frames,
    steps: [
      { n: 1, text: "Join your team's voice room", hint: "the room is on your match card" },
      join === null ? { n: 2, text: `Open ${game}`, hint: "rules in the hub" } : joinStep(join),
      { n: 3, text: ahead ? `Be in the lobby by ${at(starts, facts) ?? ""}` : "Be in the lobby now", hint: "the crew starts the match" }, // prettier-ignore
    ],
  };
}

/** A race row as the frames draw it: its bar in 5 % steps of the leader, the move as a marker. */
export function raceRow(r: Data, top: number): Data {
  const move = typeof r.move === "object" && r.move !== null ? (r.move as Data) : null;
  const points = num(r.points) ?? 0;
  return {
    ...r,
    initial: initial(r.name),
    bar: Math.max(1, Math.min(20, Math.round((20 * points) / Math.max(1, top)))),
    zone: r.in_final === true ? "in" : "out",
    trend: move?.dir === "up" || move?.dir === "down" ? { dir: move.dir, by: move.by } : null,
  };
}

/** The race or the standings so far: the rows, the cut after the last place in the final. */
export function raceView(race: Data | null): Data | null {
  if (race === null) return null;
  const rows = list(race.rows);
  const top = Math.max(1, ...rows.map((r) => num(r.points) ?? 0));
  const size = num(race.final_size) ?? 0;
  return {
    final_size: size,
    in_rows: rows.filter((r) => r.in_final === true).map((r) => raceRow(r, top)),
    out_rows: rows.filter((r) => r.in_final !== true).map((r) => raceRow(r, top)),
    cut_label: `The cut · top ${String(size)}`,
  };
}

/**
 * The race page's own head and tip (r4-06c): "Demo Game Cup · after 3 of 6 sessions · top 4 play
 * the final", and "Juno needs 2 points to take 4th back · 3 sessions left" for the closest out (back
 * when the last session took them out of the final). Sessions done: those before this one.
 */
function racePage(race: Data | null, raw: Data | null, session: Data): Data | null {
  if (race === null || raw === null) return null;
  const cup = str((session.tournament as Data | undefined)?.name) ?? "The cup";
  const size = num(race.final_size) ?? 0;
  const [n, of] = [num(session.number), num(session.of)];
  const done = n === null || of === null ? null : n - 1;
  const after = done === null ? null : `after ${String(done)} of ${String(of)} sessions`;
  const over_text = [cup, after, `top ${String(size)} play the final`].filter((p) => p !== null).join(" · "); // prettier-ignore
  const closest = list(raw.rows).find((r) => r.in_final !== true && typeof r.points_to_cut === "number"); // prettier-ignore
  if (closest === undefined) return { ...race, over_text, tip: null };
  const need = num(closest.points_to_cut) ?? 0;
  const move = (closest.move ?? null) as Data | null;
  const was = move?.dir === "down" ? (num(closest.rank) ?? 0) - (num(move.by) ?? 0) : null;
  const left = done === null || of === null ? null : of - done;
  return {
    ...race,
    over_text,
    tip: {
      name: closest.name,
      points_text: `${String(need)} point${need === 1 ? "" : "s"}`,
      goal: `to take ${place(size)}${was !== null && was <= size ? " back" : ""}`,
      left_text: left === null ? null : `${String(left)} session${left === 1 ? "" : "s"} left`,
    },
  };
}

function nowPlaying(fields: Data, facts: ZoneFacts, session: Data): Data | null {
  const now = (fields.now_playing ?? null) as Data | null;
  if (now === null) return null;
  const ends = str(now.ends_at);
  const heat = num(now.heat_minutes);
  const players = list(now.players).map((p) => ({ ...p, initial: initial(p.name) }));
  const cup = str((session.tournament as Data | undefined)?.name);
  return {
    // Its own head (06a): the live chip beside the name, the cup line with the heat's bar.
    heading: str(session.name) ?? "",
    over_text: [cup, formatOf(session), `${String(players.length)} racing`].filter((p) => p !== null).join(" · "), // prettier-ignore
    started_at: str(now.started_at),
    ends_at: ends,
    // The bar fills over the heat's length up to its end (widget.ts, a bar's span in its class).
    bar_span: ends === null || heat === null ? null : `${String(heat * 60)}s`,
    ends_text: ends === null ? null : `about ${String(heat)} min · ends ≈ ${at(ends, facts) ?? ""}`,
    players,
    stake_text: pointsText(fields.points, "+"),
    stake_tail: topWith(fields, players),
  };
}

/**
 * "a win puts Nova top of the cup": the best placed player in the heat whom a win's points take
 * level with the cup's leader or past, when the leader is not playing; else null.
 */
function topWith(fields: Data, players: Data[]): string | null {
  const rows = list(((fields.race ?? null) as Data | null)?.rows);
  const points = (fields.points ?? null) as Data | null;
  const win = Array.isArray(points?.ranks) ? num((points.ranks as unknown[])[0]) : null;
  const leader = rows[0];
  const playing = new Set(players.map((p) => p.name));
  if (win === null || leader === undefined || playing.has(leader.name)) return null;
  const who = rows.find((r) => playing.has(r.name) && (num(r.points) ?? 0) + win >= (num(leader.points) ?? 0)); // prettier-ignore
  return who === undefined ? null : `a win puts ${String(who.name)} top of the cup`;
}

function nextRows(fields: Data, facts: ZoneFacts): Data[] {
  return list(fields.next_up).map((r) => ({
    ...r,
    at_text: `${r.approx === true ? "≈ " : ""}${typeof r.at === "string" ? whenText(r.at, facts) : ""}`,
    approx: r.approx === true ? "approx" : "set",
  }));
}

/**
 * The live cycle (06a–d): the pages that have something, each with its footer ("1 / 4 · Now
 * playing") and dots. A called match breaks in at once: then only its frames play.
 */
function live(fields: Data, own: Data, facts: ZoneFacts, session: Data): Data {
  const calledNow = list(fields.called);
  if (calledNow.length > 0) return { cycle: null, breaking: called(calledNow, session, null, facts) }; // prettier-ignore
  const pages: Record<(typeof CYCLE)[number], Data | null> = {
    now: nowPlaying(fields, facts, session),
    bracket: own.bracket === true ? { bracket: true } : null,
    race: racePage(raceView((fields.race ?? null) as Data | null), (fields.race ?? null) as Data | null, session), // prettier-ignore
    // The credit phaseView wrote from the read's footage; the player draws the photo in the page.
    footage: (own.footage ?? null) as Data | null,
    // Its own head (06d): the evening's schedule, not this session's.
    next: list(fields.next_up).length === 0 ? null : { rows: nextRows(fields, facts), over_text: `${str((session.tournament as Data | undefined)?.name) ?? "The cup"} tonight` }, // prettier-ignore
  };
  const kinds = CYCLE.filter((k) => pages[k] !== null);
  const NAMES = { now: "Now playing", bracket: "Bracket", race: "Race to the final", footage: "From the hall", next: "Next up" }; // prettier-ignore
  return {
    breaking: null,
    cycle: kinds.map((kind, i) => ({
      kind,
      // Every page names all of them, null but its own: a missing name would be looked up in the
      // live section around it (tree.ts) and draw another page's part here.
      ...Object.fromEntries(CYCLE.map((k) => [k, null])),
      [kind]: pages[kind],
      footer: `${String(i + 1)} / ${String(kinds.length)} · ${NAMES[kind]}`,
      dots: kinds.map((_, j) => ({ state: j === i ? "on" : "off" })),
    })),
  };
}

function scoring(fields: Data): Data {
  return {
    states: list(fields.matches).map((m) => ({
      label: m.label,
      text: list(m.sides)
        .map((s) => String(s.name))
        .join(" vs "),
      state: m.state === "scored" ? "done" : "scoring",
      state_text: m.state === "scored" ? "done" : "being scored",
    })),
    standings: raceView((fields.standings ?? null) as Data | null),
  };
}

/** A window phase's own words, merged over its section; null for the phases after it. */
export function windowOwn(
  kind: string,
  fields: Data,
  own: Data,
  session: Data,
  facts: ZoneFacts,
): Data | null {
  // prettier-ignore
  switch (kind) {
    case "last_call":
      return lastCall(fields, session, facts);
    case "lobby":
      return lobby(fields, session, facts);
    case "teams":
      return { teams: coloured(list(fields.teams)), voice: null, head_when: headWhen("First match", fields.first_match_at, facts, false) };
    case "called":
      return { ...called(list(fields.matches), session, str(fields.starts_at), facts), voice: null, head_when: headWhen("Starts", fields.starts_at, facts, true) };
    case "live":
      return live(fields, own, facts, session);
    case "scoring":
      return scoring(fields);
    default:
      return null;
  }
}
