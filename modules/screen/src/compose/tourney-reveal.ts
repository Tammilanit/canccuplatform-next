/**
 * The reveal as the redesigned full frames draw it (#1090; ~/handover s1-redesign, FINAL.md: 08s1,
 * 08s2, r2-08a/b, r3-08s4, 08t1, 08t3, 09a, r3-09b, 09c). From the phase's start its `sequence`
 * plays full bleed over the header and the ticker (decision q2 A), each frame with its own times
 * so every screen of a zone shows the same one (tourney-motion.ts); after it the zone gets the
 * header and the ticker back, and the recap and the cup's standings take turns in it. A template
 * cannot compare, count or format, so every word, column and mark comes ready here.
 */
import type { ZoneFacts } from "./widgets.js";
import { place, whenText } from "./tourney-window.js";

type Data = Record<string, unknown>;
const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const initial = (name: unknown) =>
  Array.from(typeof name === "string" ? name.trim() : "")[0]?.toUpperCase() ?? "?";
const plus = (n: number, one: string, many: string) => `+${String(n)} ${n === 1 ? one : many}`;

const FRAMES = new Set(["winner", "places", "awards", "standings"]);
/** Cards an awards frame holds side by side (r2-08b); more spill into a second frame. */
const CARDS = 3;
/** The standings on one screen (09c): three columns at the floor; past it, "+N more". */
const ONE_SCREEN = 40;
/** Two columns at a comfortable size up to this many (r3-09b); three at the floor past it. */
const TWO_COLUMNS = 16;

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
const kicker = (session: Data, what: string) => `${str(session.name) ?? ""} · ${what}`;

/** 08s1 and 08t1: the winner slams in; a team with its players and the score, a player alone. */
function winner(fields: Data, session: Data): Data | null {
  const results = list(fields.results);
  const top = results[0];
  if (top === undefined) return null;
  const members = list(top.members);
  const others = results.slice(1);
  const score = (fields.score ?? null) as Data | null;
  const where = str(fields.advances_to);
  const team = members.length > 0 || (num(session.team_size) ?? 1) > 1;
  const named = others.slice(0, 2).map((r) => `${place(num(r.rank) ?? 0)} ${String(r.name)}`);
  const rest = others.length - named.length;
  return {
    kicker: kicker(session, "result"),
    name: top.name,
    initial: initial(top.name),
    team: team ? true : null,
    solo: team ? null : true,
    place_text: place(1),
    points_text: num(top.points) === null || team ? null : plus(num(top.points) ?? 0, "cup point", "cup points"), // prettier-ignore
    members: members.map((m) => ({ name: m.name, initial: initial(m.name) })),
    others: list(others[0]?.members).map((m) => ({ initial: initial(m.name) })),
    score: score === null ? null : { winner: score.winner, other: score.other },
    // "Nova · Juno → the final", or "then 2nd Pike · 3rd Kestrel · and 5 who took part".
    line: team
      ? [members.map((m) => String(m.name)).join(" · "), where === null ? null : `→ ${where}`].filter(Boolean).join(" ") || null // prettier-ignore
      : named.length === 0 ? null : `then ${named.join(" · ")}${rest > 0 ? ` · and ${String(rest)} who took part` : ""}`, // prettier-ignore
  };
}

/** 08s2 and 09a: the podium 2-1-3 with points, then who took part. */
function podium(fields: Data): Data | null {
  const results = list(fields.results);
  const top = [results[1], results[0], results[2]].flatMap(
    (r, i) =>
    r === undefined ? [] : [{ name: r.name, initial: initial(r.name), step: ["second", "first", "third"][i], place_text: place(num(r.rank) ?? 0), points_text: plus(num(r.points) ?? 0, "pt", "pts") }], // prettier-ignore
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
            label: each === null ? "Took part" : `Took part, +${String(each)} each`,
            people: shown.map((r) => ({ name: r.name, initial: initial(r.name) })),
            names: shown.map((r) => String(r.name)).join(", "),
            more:
              rest.length > shown.length ? `+ ${String(rest.length - shown.length)} more` : null,
          },
  };
}

/** An award as the frames draw it: its name, icon, who, the points and the reason's one line. */
function award(a: Data): Data {
  const points = num(a.points) ?? 0;
  const name = str(a.award) ?? "";
  return {
    award: a.award,
    // The name's size by its length, so a long custom name fits its column (r2-08a).
    size: name.length <= 7 ? "big" : name.length <= 12 ? "mid" : "long",
    icon: str(a.icon) ?? "medal",
    name: a.name,
    initial: initial(a.name),
    points_text: plus(points, "point", "points"),
    reason: str(a.reason) ?? str(a.stat),
  };
}

/** The awards: one big (r2-08a), or up to three cards a frame (r2-08b). */
function awardFrames(fields: Data, session: Data): Data[] {
  const all = list(fields.awards).map(award);
  if (all.length === 1) return [{ kicker: kicker(session, "award"), one: all[0], cards: null }];
  const frames: Data[] = [];
  for (let i = 0; i < all.length; i += CARDS)
    frames.push({
      kicker: kicker(session, "the awards"),
      one: null,
      cards: all.slice(i, i + CARDS),
    });
  return frames;
}

/** A standings row: the shown place, the move as a marker, this session's points and the marks. */
function boardRow(r: Data, i: number, size: number): Data {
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
    move: by === 0 ? null : { dir: by > 0 ? "up" : "down", by: Math.abs(by) },
    gained_text: gained > 0 ? `+${String(gained)}` : null,
    marks,
    // Lit: what this session changed for them (r3-08s4: moved, or a new award).
    lit: by !== 0 || marks.some((m) => m.fresh === "fresh") ? "lit" : "plain",
  };
}

/** The standings in columns on one screen: two up to 16, three at the floor up to 40, then "+N more". */
export function boardView(standings: Data | null, facts: ZoneFacts): Data | null {
  if (standings === null) return null;
  const size = num(standings.final_size) ?? 0;
  const all = list(standings.rows);
  if (all.length === 0) return null;
  const over = all.length > ONE_SCREEN;
  const rows = (over ? all.slice(0, ONE_SCREEN - 1) : all).map((r, i) => boardRow(r, i, size));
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
    more_text: more > 0 ? `+${String(more)} more` : null,
    final_text: size > 0 ? `top ${String(size)} play the final${final === null ? "" : ` ${whenText(final, facts)}`}` : null, // prettier-ignore
    legend: [...legend.values()],
    tie: str(standings.tie),
    size,
  };
}

/** The pill under the reveal's standings: a tie at the cut, else the new awards, else the moves. */
function callout(fields: Data, board: Data): Data | null {
  const rows = list(board.columns).flatMap((c) => list(c.rows));
  const size = num(board.size) ?? 0;
  const [inside, out] = [rows[size - 1], rows[size]];
  const tie = str(board.tie);
  if (tie !== null && inside !== undefined && out !== undefined)
    return { text: `${String(inside.name)} level with ${String(out.name)} on ${String(inside.points)}, ${tie}`, awards: null }; // prettier-ignore
  const given = list(fields.awards);
  if (given.length > 0)
    return { text: null, awards: given.map((a) => ({ icon: str(a.icon) ?? "medal", text: `${String(a.name)}, ${String(a.award)}` })) }; // prettier-ignore
  const up = (r: Data) => (r.move as Data | null)?.dir === "up";
  // Only a move across the cut is news: from out (or new) to in, or from in to out.
  const wasIn = (r: Data) => { const b = num(r.before); return b !== null && b <= size; }; // prettier-ignore
  // No row with a place before (a cup's first session, or a read that gives no moves): a null
  // `before` then means "not known", not "new", so nobody climbs in.
  const known = rows.some((r) => num(r.before) !== null);
  const parts = [
    rows[0] !== undefined && up(rows[0]) ? `${String(rows[0].name)} takes the lead` : null,
    ...rows.slice(1, size).filter((r) => known && !wasIn(r)).map((r) => `${String(r.name)} climbs into the top ${String(size)}`), // prettier-ignore
    ...rows.slice(size).filter(wasIn).slice(0, 1).map((r) => `${String(r.name)} drops below the cut`), // prettier-ignore
  ].filter((p): p is string => p !== null);
  return parts.length === 0 ? null : { text: parts.slice(0, 3).join(" · "), awards: null };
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
function recapView(fields: Data, session: Data): Data | null {
  const recap = (fields.recap ?? null) as Data | null;
  const top = podium(fields);
  if (recap === null || top === null) return null;
  const stat = (recap.stat ?? null) as Data | null;
  const clip = (recap.clip ?? null) as Data | null;
  const cup = str((session.tournament as Data | undefined)?.name);
  const [n, of] = [num(session.number), num(session.of)];
  return {
    over_text: [cup, n !== null && of !== null ? `session ${String(n)} of ${String(of)}` : null].filter(Boolean).join(" · "), // prettier-ignore
    heading: str(session.name) ?? "",
    ...top,
    awards: list(fields.awards).slice(0, 2).map(award),
    stat: stat === null ? null : { label: stat.label, name: stat.name, value: stat.value },
    clip:
      clip === null
        ? null
        : { by: `Best clip · muted · sent by ${str(clip.name) ?? "someone taking part"}` },
  };
}

/**
 * The reveal's own section: the full-bleed run while it plays, else the recap and the standings
 * taking turns in the zone (`pages`, the live cycle's turn, tourney-motion.ts).
 */
export function revealOwn(fields: Data, session: Data, since: unknown, facts: ZoneFacts): Data {
  const end = bleedUntil(fields, since);
  const board = boardView((fields.standings ?? null) as Data | null, facts);
  if (end !== null && facts.now.getTime() < end) {
    let at = Date.parse(String(since));
    const frames: Data[] = [];
    for (const f of sequenceOf(fields)) {
      const ms = f.seconds * 1000;
      const parts: (Data | null)[] =
        f.frame === "winner"
          ? [winner(fields, session)]
          : f.frame === "places"
            ? [podium(fields)]
            : f.frame === "awards"
              ? awardFrames(fields, session)
              : [board === null ? null : { ...board, title: "The cup", sub: `after ${str(session.name) ?? "the session"}${board.final_text === null ? "" : ` · ${str(board.final_text) ?? ""}`}`, callout: callout(fields, board) }]; // prettier-ignore
      const shown = parts.filter((p): p is Data => p !== null);
      shown.forEach((p, i) => frames.push(frameOf(f.frame, at + (ms * i) / shown.length, at + (ms * (i + 1)) / shown.length, p))); // prettier-ignore
      at += ms;
    }
    return { bleed: true, frames, pages: null, cycle_from: null };
  }
  const recap = recapView(fields, session);
  const cup = str((session.tournament as Data | undefined)?.name) ?? "The cup";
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
