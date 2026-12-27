/**
 * The reveal as the redesigned full frames draw it (#1090; ~/handover s1-redesign, FINAL.md: 08s1,
 * 08s2, r2-08a/b, r3-08s4, 08t1, 08t3, 09a, r3-09b, 09c). From the phase's start its `sequence`
 * plays full bleed over the header and the ticker (decision q2 A), each frame with its own times
 * so every screen of a zone shows the same one (tourney-motion.ts); after it the zone gets the
 * header and the ticker back, and the recap and the cup's standings take turns in it. A template
 * cannot compare, count or format, so every word, column and mark comes ready here.
 */
import type { ZoneFacts } from "./widgets.js";
import { onwardName, placeIn, spotOf, whenText } from "./tourney-words.js";
import { words } from "./words.js";
import type { Say, ScreenKey } from "./words.js";

type Data = Record<string, unknown>;
const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const initial = (name: unknown) =>
  Array.from(typeof name === "string" ? name.trim() : "")[0]?.toUpperCase() ?? "?";

const FRAMES = new Set(["winner", "places", "awards", "standings"]);
/** Cards an awards frame holds side by side (r2-08b); more spill into a second frame. */
const CARDS = 3;
/** The standings on one screen (09c): three columns at the floor; past it, "+N more". */
const ONE_SCREEN = 40;
/** Two columns at a comfortable size up to this many (r3-09b); three at the floor past it. */
const TWO_COLUMNS = 16;
/** Up to this many moved rows each say where they were (08t3); more are told by the arrows. */
const TOLD = 2;

/** The run of full frames from the reveal's start, as the read gives it; [] without one. */
export function sequenceOf(fields: Data): { frame: string; seconds: number }[] {
  return list(fields.sequence).flatMap(
    (f) =>
    typeof f.frame === "string" && FRAMES.has(f.frame) && typeof f.seconds === "number" && f.seconds > 0 ? [{ frame: f.frame, seconds: f.seconds }] : [], // prettier-ignore
  );
}

/** When the full-bleed run ends, or null when the reveal has none (or no start to count from). */
export function bleedUntil(fields: Data, since: unknown): number | null {
  const start = typeof since === "string" ? Date.parse(since) : NaN;
  const seconds = sequenceOf(fields).reduce((a, f) => a + f.seconds, 0);
  return Number.isFinite(start) && seconds > 0 ? start + seconds * 1000 : null;
}

/** "Demo Game Warm-up · result": the kicker over a frame. */
const kicker = (session: Data, ...what: (string | null)[]) =>
  [str(session.name) ?? "", ...what].filter((w) => w !== null).join(" · ");

/** The match's round and number in the screen's language from the read's parts, else its English. */
function matchOf(fields: Data, say: Say): { round: string | null; match: string | null } {
  const at = spotOf(fields, say);
  return at.round === null ? { round: str(fields.round_name), match: str(fields.match_name) } : at;
}

const lineOf = (lead: string | null, strong: string, to: string | null, tail: string | null) =>
  strong === "" && to === null && tail === null ? null : { lead, strong, to, tail };

/**
 * 08s1 and 08t1: the winner slams in; a team with its players and the score, a player alone, with
 * a match's score.
 */
function winner(fields: Data, session: Data, say: Say): Data | null {
  const results = list(fields.results);
  const top = results[0];
  if (top === undefined) return null;
  const members = list(top.members);
  const others = results.slice(1);
  const score = (fields.score ?? null) as Data | null;
  // Where it goes and who drops in the screen's language from the read's parts (#1606), else
  // the read's English.
  const where = onwardName(fields.advances_side, fields.advances_place, say) ?? str(fields.advances_to); // prettier-ignore
  const lower = fields.drops_to_lower === true;
  const drops = lower ? null : str(fields.drops_to);
  const team = members.length > 0 || (num(session.team_size) ?? 1) > 1;
  // A solo two-sided match that sends its winner on (a 1v1 bracket's) reads like a team's: where
  // it goes and who drops; its name is the slam's, so the line's bold part stays empty.
  const onward = !team && results.length === 2 && (where !== null || drops !== null || lower);
  const named = others
    .slice(0, 2)
    .map((r) => `${placeIn(num(r.rank) ?? 0, say.lang)} ${String(r.name)}`);
  const rest = others.length - named.length;
  const at = matchOf(fields, say);
  const dropped = others[0] === undefined ? null : lower ? say("tourney.reveal.drops_lower", { name: String(others[0].name) }) : drops === null ? null : say("tourney.reveal.drops", { name: String(others[0].name), where: drops }); // prettier-ignore
  return {
    // A bracket's match by its round and number (08t1), else the session's result (08s1).
    kicker: at.match ?? at.round ? kicker(session, at.round, at.match) : kicker(session, say("tourney.reveal.result")), // prettier-ignore
    name: top.name,
    initial: initial(top.name),
    team: team ? true : null,
    solo: team ? null : true,
    place_text: placeIn(1, say.lang),
    points_text: num(top.points) === null || team ? null : say("tourney.reveal.cup_points", { n: num(top.points) ?? 0 }), // prettier-ignore
    members: members.map((m) => ({ name: m.name, initial: initial(m.name) })),
    others: list(others[0]?.members).map((m) => ({ initial: initial(m.name) })),
    score: score === null ? null : { winner: score.winner, other: score.other },
    // In parts the look colours: "Nova · Juno" "→ upper semi-final" "· Team Charlie drops to
    // the lower bracket" (08t1), or "then" "2nd Pike · 3rd Kestrel" "· and 5 who took part" (08s1).
    line: team || onward
      ? lineOf(null, members.map((m) => String(m.name)).join(" · "), where === null ? null : `→ ${where}`, dropped) // prettier-ignore
      : named.length === 0 ? null : lineOf(say("tourney.reveal.then"), named.join(" · "), null, rest > 0 ? say("tourney.reveal.rest", { n: rest }) : null), // prettier-ignore
  };
}

/** 08s2 and 09a: the podium 2-1-3 with points, then who took part. */
function podium(fields: Data, say: Say): Data | null {
  const results = list(fields.results);
  const top = [results[1], results[0], results[2]].flatMap(
    (r, i) =>
    r === undefined ? [] : [{ name: r.name, initial: initial(r.name), step: ["second", "first", "third"][i], place_text: placeIn(num(r.rank) ?? 0, say.lang), points_text: say("tourney.reveal.pts", { n: num(r.points) ?? 0 }) }], // prettier-ignore
  );
  if (top.length === 0) return null;
  const rest = results.slice(3);
  // A solo result's `points` holds its awards too: only the placing points are the same for all.
  const placed = new Set(rest.map((r) => num(r.points_placing)));
  const each = placed.size === 1 ? ([...placed][0] ?? null) : null;
  const shown = rest.slice(0, 5);
  return {
    steps: top,
    took_part:
      rest.length === 0
        ? null
        : {
            label: each === null ? say("tourney.reveal.took_part") : say("tourney.reveal.took_part_each", { n: each }), // prettier-ignore
            people: shown.map((r) => ({ name: r.name, initial: initial(r.name) })),
            names: shown.map((r) => String(r.name)).join(", "),
            more:
              rest.length > shown.length ? say("tourney.more", { n: rest.length - shown.length }) : null, // prettier-ignore
          },
  };
}

/** An award's stat in the screen's language from the read's kind and value (#1606), "24 tappoa". */
function statText(a: Data, say: Say): string | null {
  const n = num(a.stat_value);
  if (n === null) return null;
  return a.stat_kind === "kills" ? say("tourney.reveal.award_stat.kills", { n }) : a.stat_kind === "score" ? say("tourney.reveal.award_stat.score", { n }) : null; // prettier-ignore
}

/** An award as the frames draw it: its name, icon, who, the points and the reason's one line. */
function award(a: Data, say: Say): Data {
  const points = num(a.points) ?? 0;
  const name = str(a.award) ?? "";
  return {
    award: a.award,
    // The name's size by its length, so a long custom name fits its column (r2-08a).
    size: name.length <= 7 ? "big" : name.length <= 12 ? "mid" : "long",
    icon: str(a.icon) ?? "medal",
    name: a.name,
    initial: initial(a.name),
    points_text: say("tourney.reveal.points", { n: points }),
    reason: str(a.reason) ?? statText(a, say) ?? str(a.stat),
  };
}

/** The awards: one big (r2-08a), or up to three cards a frame (r2-08b). */
function awardFrames(fields: Data, session: Data, say: Say): Data[] {
  const all = list(fields.awards).map((a) => award(a, say));
  const at = matchOf(fields, say);
  const match = at.match ?? at.round;
  if (all.length === 1) return [{ kicker: kicker(session, match, say("tourney.reveal.award")), one: all[0], cards: null }]; // prettier-ignore
  const frames: Data[] = [];
  for (let i = 0; i < all.length; i += CARDS)
    frames.push({
      kicker: kicker(session, match, say("tourney.reveal.awards")),
      one: null,
      cards: all.slice(i, i + CARDS),
    });
  return frames;
}

/**
 * A standings row: the shown place, the move as a marker ("–" for none, nothing when the place
 * before is not known), this session's points and the marks; "was 5th" when `told`. `from` is its
 * row in the old order (`from-3`, `from-below` past the shown rows), for the standings frame's
 * slide from the old order to the new (tourney-motion.ts); `stay` when it keeps its row.
 */
function boardRow(r: Data, i: number, size: number, told: boolean, from: string, say: Say): Data {
  const [rank, before] = [num(r.rank) ?? i + 1, num(r.before)];
  const by = before === null ? 0 : before - rank;
  const gained = num(r.gained) ?? 0;
  const marks = list(r.awards).map((a) => ({ icon: str(a.icon) ?? "medal", name: a.name, fresh: a.fresh === true ? "fresh" : "old" })); // prettier-ignore
  return {
    rank,
    before,
    name: r.name,
    initial: initial(r.name),
    points: num(r.points) ?? 0,
    zone: i < size ? "in" : "out",
    // The line before the first one out (r3-08s4): its own row, drawn by the look.
    cut: i === size && size > 0 ? true : null,
    move: before === null ? null : by === 0 ? { dir: "flat", by: "–" } : { dir: by > 0 ? "up" : "down", by: Math.abs(by) }, // prettier-ignore
    was_text: told && before !== null && by !== 0 ? say("tourney.reveal.was", { place: placeIn(before, say.lang) }) : null, // prettier-ignore
    gained_text: gained > 0 ? `+${String(gained)}` : null,
    marks,
    // Lit: what this session changed for them (r3-08s4: moved, or a new award).
    lit: by !== 0 || marks.some((m) => m.fresh === "fresh") ? "lit" : "plain",
    from,
  };
}

/**
 * Each row's row in the old order: the rows with a place before, by that place (equal places in
 * the new order), so shared places ("9, 9") and newcomers (no place before) leave no gap.
 */
function oldRows(all: Data[], shown: number): string[] {
  const old = all.flatMap((r, i) => { const b = num(r.before); return b === null ? [] : [{ b, i }]; }).sort((x, y) => x.b - y.b || x.i - y.i); // prettier-ignore
  const at = new Map(old.map((o, slot) => [o.i, slot]));
  return all.map((_, i) => {
    const slot = at.get(i);
    return slot === undefined || slot === i ? "stay" : slot >= shown ? "from-below" : `from-${String(slot)}`; // prettier-ignore
  });
}

/** The standings in columns on one screen: two up to 16, three at the floor up to 40, then "+N more". */
export function boardView(standings: Data | null, facts: ZoneFacts): Data | null {
  if (standings === null) return null;
  const size = num(standings.final_size) ?? 0;
  const all = list(standings.rows);
  if (all.length === 0) return null;
  const over = all.length > ONE_SCREEN;
  // A change of one or two rows (a team match's award, 08t3) is told in full: "was 5th".
  const moved = all.filter((r, i) => num(r.before) !== null && num(r.before) !== (num(r.rank) ?? i + 1)).length; // prettier-ignore
  const told = moved > 0 && moved <= TOLD;
  const shown = over ? ONE_SCREEN - 1 : all.length;
  const from = oldRows(all, shown);
  const say = words(facts.lang);
  const rows = all.slice(0, shown).map((r, i) => boardRow(r, i, size, told, from[i] ?? "stay", say)); // prettier-ignore
  const cols = all.length > TWO_COLUMNS ? 3 : 2;
  const per = Math.ceil(rows.length / cols);
  const columns = Array.from({ length: cols }, (_, c) => ({ rows: rows.slice(c * per, (c + 1) * per) })).filter((c) => c.rows.length > 0); // prettier-ignore
  const more = all.length - rows.length + (num(standings.more) ?? 0);
  const final = str(standings.final_at);
  // By name, not icon: every award kept without an icon (and every crew's own) is a medal.
  const legend = new Map<string, Data>();
  for (const r of rows) for (const m of list(r.marks)) legend.set(String(m.name), { icon: m.icon, name: m.name }); // prettier-ignore
  return {
    density: cols === 3 ? "three" : "two",
    columns,
    more_text: more > 0 ? say("tourney.reveal.more", { n: more }) : null,
    final_text: size <= 0 ? null : final === null ? say("tourney.race.final", { n: size }) : say("tourney.race.final_at", { n: size, when: whenText(final, facts) }), // prettier-ignore
    legend: [...legend.values()],
    tie: str(standings.tie),
    tie_reason: str(standings.tie_reason),
    size,
  };
}

const TIE_REASONS = new Set(["wins", "played", "tie_break", "undecided"]);

/**
 * The tie's reason after "level with Pike on 12", in the screen's language from the read's
 * `tie_reason` (#1606), else the read's English `tie`. An unsettled tie ("level: the tie-break
 * game decides") follows a colon: "level" is said once.
 */
function tieWhy(tie: string, reason: string | null, say: Say): string {
  if (reason !== null && TIE_REASONS.has(reason)) {
    const text = say(`tourney.reveal.tie.${reason}` as ScreenKey);
    return reason === "undecided" ? `: ${text}` : `, ${text}`;
  }
  return tie.startsWith("level: ") ? `: ${tie.slice("level: ".length)}` : `, ${tie}`;
}

/** The pill under the reveal's standings: a tie at the cut, else the new awards, else the moves. */
function callout(fields: Data, board: Data, say: Say): Data | null {
  const rows = list(board.columns).flatMap((c) => list(c.rows));
  const size = num(board.size) ?? 0;
  const [inside, out] = [rows[size - 1], rows[size]];
  const tie = str(board.tie);
  const moves = movesAcross(rows, size, say);
  if (tie !== null && inside !== undefined && out !== undefined) {
    // 08t3: "Juno climbs into the top 4 · level with Pike on 12, ahead on wins".
    // The one out of the tie is named in it: its drop below the cut is not said twice. Moves
    // go by their row, not by name: "Jo Kim" climbing in is news while "Jo" drops out.
    const lead = moves.filter((m) => m.row !== out);
    const why = tieWhy(tie, str(board.tie_reason), say);
    const level = say("tourney.reveal.level", { name: String(out.name), points: typeof inside.points === "number" ? inside.points : String(inside.points), why }); // prettier-ignore
    const named = lead.some((m) => m.row === inside);
    return { lead: lead.length === 0 ? null : lead.map((m) => m.text).join(" · "), text: named ? level : `${String(inside.name)} ${level}`, awards: null }; // prettier-ignore
  }
  const given = list(fields.awards);
  if (given.length > 0)
    return { lead: null, text: null, awards: given.map((a) => ({ icon: str(a.icon) ?? "medal", text: `${String(a.name)}, ${String(a.award)}` })) }; // prettier-ignore
  return moves.length === 0 ? null : { lead: null, text: moves.map((m) => m.text).join(" · "), awards: null }; // prettier-ignore
}

/** The moves across the cut, at most three: the leader's, who came in, the first who fell out. */
function movesAcross(rows: Data[], size: number, say: Say): { row: Data; text: string }[] {
  const up = (r: Data) => (r.move as Data | null)?.dir === "up";
  // Only a move across the cut is news: from out (or new) to in, or from in to out.
  const wasIn = (r: Data) => { const b = num(r.before); return b !== null && b <= size; }; // prettier-ignore
  // No row with a place before (a cup's first session, or a read that gives no moves): a null
  // `before` then means "not known", not "new", so nobody climbs in.
  const known = rows.some((r) => num(r.before) !== null);
  const move = (row: Data, key: "tourney.reveal.leads" | "tourney.reveal.climbs" | "tourney.reveal.drops_cut") => ({ row, text: say(key, { name: String(row.name), n: size }) }); // prettier-ignore
  return [
    ...rows.slice(0, 1).filter(up).map((r) => move(r, "tourney.reveal.leads")), // prettier-ignore
    ...rows.slice(1, size).filter((r) => known && !wasIn(r)).map((r) => move(r, "tourney.reveal.climbs")), // prettier-ignore
    ...rows.slice(size).filter(wasIn).slice(0, 1).map((r) => move(r, "tourney.reveal.drops_cut")), // prettier-ignore
  ].slice(0, 3);
}

/**
 * The standings frame's head: after the match or the session, then a match's one award ("after
 * match 1 · Juno's MVP point", 08t3), else when the final is (r3-08s4).
 */
function subOf(fields: Data, session: Data, board: Data, say: Say): string {
  const at = matchOf(fields, say);
  const match = at.match ?? at.round;
  const given = list(fields.awards);
  const one = match !== null && given.length === 1 ? given[0] : undefined;
  // English says "after match 1"; Finnish keeps the name's capital: "tilanne: Ottelu 1".
  const named = match === null ? null : say.lang === "en" ? match.toLowerCase() : match;
  const after = say("tourney.reveal.after", { what: named ?? str(session.name) ?? say("tourney.reveal.the_session") }); // prettier-ignore
  const tail = one !== undefined ? say(num(one.points) === 1 ? "tourney.reveal.award_point" : "tourney.reveal.award_points", { name: String(one.name), award: String(one.award) }) : str(board.final_text); // prettier-ignore
  return tail === null ? after : `${after} · ${tail}`;
}

/** One frame of the run: its times, and only its own kind's section (the others null, not missing). */
const frameOf = (kind: string, from: number, until: number, own: Data | null): Data => ({
  from: new Date(from).toISOString(),
  until: new Date(until).toISOString(),
  kind,
  winner: null,
  places: null,
  awards: null,
  standings: null,
  [kind]: own,
});

/** The recap (09a): the session's podium, who took part, its awards, its best stat and clip. */
function recapView(fields: Data, session: Data, say: Say): Data | null {
  const recap = (fields.recap ?? null) as Data | null;
  const top = podium(fields, say);
  if (recap === null || top === null) return null;
  const stat = (recap.stat ?? null) as Data | null;
  const clip = (recap.clip ?? null) as Data | null;
  const cup = str((session.tournament as Data | undefined)?.name);
  const [n, of] = [num(session.number), num(session.of)];
  return {
    over_text: [cup, n !== null && of !== null ? say("tourney.reveal.session_of", { n, of }) : null].filter(Boolean).join(" · "), // prettier-ignore
    heading: str(session.name) ?? "",
    ...top,
    awards: list(fields.awards)
      .slice(0, 2)
      .map((a) => award(a, say)),
    stat: stat === null ? null : { label: stat.kind === "kills" || stat.kind === "score" ? say(`tourney.reveal.stat.${stat.kind}`) : stat.label, name: stat.name, value: stat.value }, // prettier-ignore
    clip:
      clip === null
        ? null
        : { by: say("tourney.reveal.best_clip", { name: str(clip.name) ?? say("tourney.footage.someone") }) }, // prettier-ignore
  };
}

/**
 * The reveal's own section: the full-bleed run while it plays, else the recap and the standings
 * taking turns in the zone (`pages`, the live cycle's turn, tourney-motion.ts).
 */
export function revealOwn(fields: Data, session: Data, since: unknown, facts: ZoneFacts): Data {
  const end = bleedUntil(fields, since);
  const board = boardView((fields.standings ?? null) as Data | null, facts);
  const say = words(facts.lang);
  if (end !== null && facts.now.getTime() < end) {
    let at = Date.parse(String(since));
    const frames: Data[] = [];
    for (const f of sequenceOf(fields)) {
      const ms = f.seconds * 1000;
      const parts: (Data | null)[] =
        f.frame === "winner"
          ? [winner(fields, session, say)]
          : f.frame === "places"
            ? [podium(fields, say)]
            : f.frame === "awards"
              ? awardFrames(fields, session, say)
              : [board === null ? null : { ...board, title: say("tourney.the_cup"), sub: subOf(fields, session, board, say), callout: callout(fields, board, say) }]; // prettier-ignore
      const shown = parts.filter((p): p is Data => p !== null);
      shown.forEach((p, i) => frames.push(frameOf(f.frame, at + (ms * i) / shown.length, at + (ms * (i + 1)) / shown.length, p))); // prettier-ignore
      at += ms;
    }
    return { bleed: true, frames, pages: null, cycle_from: null };
  }
  const recap = recapView(fields, session, say);
  const cup = str((session.tournament as Data | undefined)?.name) ?? say("tourney.the_cup");
  const pages = (
    [
      recap === null ? null : { kind: "recap", recap, board: null },
      board === null ? null : { kind: board.density === "three" ? "standings-wide" : "standings", recap: null, board: { ...board, cup } }, // prettier-ignore
    ] as (Data | null)[]
  ).filter((p): p is Data => p !== null);
  // The pages turn from the run's end, so the first after it is the recap from its start.
  const from = end === null ? null : new Date(end).toISOString();
  return { bleed: null, frames: null, pages: pages.length === 0 ? null : pages, cycle_from: from };
}
