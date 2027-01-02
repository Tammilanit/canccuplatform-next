/**
 * Finals' view-models (#1730; contracts/screen.md, Finals): the small box (`finals`) and the tag
 * beside the clock, both from one state (finals.ts), in the event's words. Only names of teams,
 * the champions' players, the app's round names and counts reach them (finals.ts copies nothing
 * else), and every team is spelled out: "Team 3", never a bare number.
 */
import type { FinalsModel, ModelMatch, ModelTeam, RoundKind } from "./finals.js";
import type { Say, ScreenKey } from "./words.js";

/** More road than this and only the present step keeps its words (the 9 and 12 team formats). */
const NAMED_STEPS = 5;

export const teamName = (t: ModelTeam, say: Say): string =>
  t.bare ? say("finals.team", { n: t.name }) : t.name;

/**
 * The app's plain round names in the event's words; every other name ("Second Chance Quick Cash")
 * as the app gives it. By the whole name, not the kind: a last round named "Cashout" stays so.
 */
const PLAIN_NAMES = new Map<string, ScreenKey>([["Semifinal", "finals.name.semi"], ["Final", "finals.name.final"], ["Final (Best of 3)", "finals.name.final_bo3"]]); // prettier-ignore
export function roundName(name: string, say: Say): string {
  const n = /^Round (\d+)$/.exec(name)?.[1];
  if (n !== undefined) return say("finals.name.round", { n: Number(n) });
  const plain = PLAIN_NAMES.get(name);
  return plain === undefined ? name : say(plain);
}

const stepName = (name: string, kind: RoundKind | "signup", say: Say): string =>
  kind === "signup" ? say("finals.road.signup") : kind === "semi" ? say("finals.road.semi") : kind === "final" ? say("finals.road.final") : roundName(name, say); // prettier-ignore

function matchView(m: ModelMatch, say: Say): Record<string, unknown> {
  const teams = m.teams.map((t) => ({
    name: teamName(t, say),
    mark: t.mark,
    // A series shows each team's wins; a decided game its winner.
    mark_text: t.wins !== undefined ? say("finals.wins", { n: t.wins }) : t.won ? say("finals.win") : null, // prettier-ignore
  }));
  return {
    label: say("finals.match", { n: m.number }),
    // "live" only from who is in its teams' voice rooms (#1731); "to play" otherwise.
    note: m.live ? say("finals.live") : m.open ? say("finals.to_play") : null,
    teams,
  };
}

function playingView(m: FinalsModel, say: Say): Record<string, unknown> {
  const road = m.road ?? [];
  const allNamed = road.length <= NAMED_STEPS;
  const matches = (m.matches ?? []).map((x) => matchView(x, say));
  const through = (m.through ?? []).map((x) => ({
    // A name never breaks inside (TEAM / 7): its own spaces do not break, the line wraps between names.
    text: `${roundName(x.name, say)}: ${x.teams.map((t) => teamName(t, say).replace(/ /g, "\u00a0")).join(", ")}`,
  }));
  const marked = (m.matches ?? []).some((x) => x.teams.some((t) => t.mark === "through" || t.mark === "again")); // prettier-ignore
  return {
    title: say("finals.being_played", { round: roundName(m.round?.name ?? "", say) }),
    // More than five steps: the other bars bare, the present one keeps its name.
    road: road.map((s) => ({ name: stepName(s.name, s.kind, say), step: s.step, named: allNamed || s.step === "now" })), // prettier-ignore
    matches,
    count: matches.length,
    through,
    // Beside the through line too: the box shows the legend where that line has no room. In two
    // parts: short of room on its line the white one goes, and the gold keeps its meaning.
    legend: marked ? { gold: say("finals.legend_gold"), white: say("finals.legend_white") } : null, // prettier-ignore
  };
}

/** The `finals` widget's fields; null while Finals shows nothing. */
export function finalsFields(
  m: FinalsModel | null | undefined,
  say: Say,
): Record<string, unknown> | null {
  // prettier-ignore
  if (m == null) return null;
  const places = m.places;
  return {
    state: m.state,
    kicker: say("finals.kicker"),
    signup: m.state === "signup" && places !== undefined ? { places_text: say("finals.places_left", { n: places.left }) } : null, // prettier-ignore
    full: m.state === "full" && places !== undefined ? { count_text: say("finals.count", { n: places.signed_up, capacity: places.capacity }) } : null, // prettier-ignore
    playing: m.state === "round" || m.state === "final" ? playingView(m, say) : null,
    champions:
      m.champions === undefined
        ? null
        : {
            team: teamName(m.champions.team, say),
            players_text: m.champions.players.join(" · "),
            season: m.season,
          },
  };
}

/** The tag's words: a `turns` list takes turns in the one tag (the player's header-chips.ts). */
export interface FinalsTag {
  label: string;
  text: string;
  /** `short`: the words when `text` has no room in the header (Join: /finals). */
  turns: { text: string; short?: string }[] | null;
}

/**
 * The tag beside the clock, from sign-up's opening to the champions: never "live" by itself
 * (plan 6c: the small box says it beside a match, #1731). Sign-up says how to join and the
 * places left in turns.
 */
export function finalsTag(m: FinalsModel | null | undefined, say: Say): FinalsTag | null {
  if (m == null) return null;
  const label = say("chips.finals.label");
  const tag = (text: string, turns: FinalsTag["turns"] = null): FinalsTag => ({ label, text, turns }); // prettier-ignore
  switch (m.state) {
    case "signup": {
      // How to join is the tag's main job: where its words have no room, a short form says it.
      const join = { text: say("chips.finals.join"), short: say("chips.finals.join_short") };
      return tag("", [join, { text: say("finals.places_left", { n: m.places?.left ?? 0 }) }]);
    }
    case "full":
      return tag(say("chips.finals.full"));
    case "round":
    case "final": {
      const kind = m.round?.kind ?? "round";
      if (kind === "round") return tag(say("chips.finals.round", { n: m.round?.number ?? 1 }));
      return tag(say(kind === "semi" ? "chips.finals.semi" : "chips.finals.final"));
    }
    case "champions":
      return tag(say("chips.finals.champions", { team: m.champions === undefined ? "" : teamName(m.champions.team, say) })); // prettier-ignore
  }
}
