/**
 * The evening's stories on the screens (#950; step 7 plan, sheet 24's Evening views): the
 * tournament's read (contracts/tournament.md, The screens' read) feeds a widget each, empty while
 * the read has nothing for it, so a box's rotation skips it. They play in the pool (pool.ts), and
 * the hype curve sizes them (pool-weights.ts). Their titles and lines are said in the event's
 * language from the parts the read sends beside its English (#1648); a part missing (an older
 * tournament) keeps the read's own text.
 */
import { number } from "@lanstage/kit/i18n";
import { cardOf } from "./tourney-phase.js";
import type { TourneyFeed } from "./tourney.js";
import { placeIn } from "./tourney-words.js";
import { words } from "./words.js";
import type { Say, ScreenKey } from "./words.js";

type Data = Record<string, unknown>;

/** Each story widget and the part of the read that feeds it. */
const FEEDS = {
  player_spotlight: "spotlights",
  stat_highlight: "stat_highlights",
  rivalry: "rivalry",
  climber: "climber",
  session_recap: "recap",
  best_moments: "best_moments",
} as const;

type Show = keyof typeof FEEDS;

export const SHOW_TYPES = Object.keys(FEEDS) as Show[];

const TITLES: Record<Show, ScreenKey> = {
  player_spotlight: "show.spotlight.title",
  stat_highlight: "show.stats.title",
  rivalry: "show.rivalry.title",
  climber: "show.climber.title",
  session_recap: "show.recap.title",
  best_moments: "show.moments.title",
};

/** The stats the tournament reads off score screens (show.ts there), in its order. */
const STATS = new Set(["kills", "score", "assists", "deaths"]);
type Stat = "kills" | "score" | "assists" | "deaths";

const isShow = (type: string): type is Show => type in FEEDS;
const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const statOf = (v: unknown): Stat | null => (typeof v === "string" && STATS.has(v) ? (v as Stat) : null); // prettier-ignore

/**
 * A stat's count as `lang` says it ("24 tappoa", "tulos 3120"), and the words before and after its
 * number, so a template draws the number big between them; an unknown stat as the read says it.
 */
function statWords(kind: unknown, value: unknown, say: Say, own: unknown) {
  const stat = statOf(kind);
  const n = num(value);
  if (stat === null || n === null) {
    const unit = typeof kind === "string" ? kind : "";
    return { text: typeof own === "string" ? own : `${String(value)} ${unit}`, lead: "", unit };
  }
  const text = say(`show.stat.${stat}.value`, { n });
  // A plural's `#` is the number as the language writes it ("9 120"), a plain `{n}` as it is.
  const shown = [number(n, say.lang), String(n)].find((x) => text.includes(x)) ?? String(n);
  const at = text.indexOf(shown);
  return { text, lead: text.slice(0, at).trim(), unit: text.slice(at + shown.length).trim() };
}

/** A spotlight's headline from its kind and run; else the read's own. */
function headlineOf(c: Data, say: Say): unknown {
  const n = num(c.headline_n);
  if ((c.headline_kind === "wins" || c.headline_kind === "podiums") && n !== null) return say(`show.headline.${c.headline_kind}`, { n }); // prettier-ignore
  if (c.headline_kind === "most_mvps" || c.headline_kind === "first_win") return say(`show.headline.${c.headline_kind}`); // prettier-ignore
  return c.headline;
}

function spotlight(part: Data, say: Say): Data {
  const cards = list(part.cards).map((c) => ({ ...cardOf(c, say), headline: headlineOf(c, say) }));
  return { ...part, cards };
}

function statCard(c: Data, say: Say): Data {
  const stat = statOf(c.stat);
  const title = stat === null ? c.title : say(`show.stat.${stat}.title`);
  return { ...c, title, ...statWords(c.stat, c.value, say, c.text) };
}

function recap(part: Data, say: Say): Data {
  const podium = list(part.podium).map((p) => {
    const rank = num(p.rank);
    return rank === null ? p : { ...p, place: placeIn(rank, say.lang) };
  });
  const s = part.stat == null ? null : (part.stat as Data);
  const kind = statOf(s?.kind);
  const value = num(s?.value);
  const stat =
    s === null || kind === null || value === null
      ? s
      : { ...s, text: say("show.recap.stat", { label: say(`show.stat.${kind}.short`), name: String(s.name), value: String(value) }) }; // prettier-ignore
  return { ...part, podium, stat };
}

function moment(m: Data, say: Say): Data {
  // `winner`: the result line already names them, so the template draws no name under it (#1666).
  if (m.kind === "winner") return { ...m, headline: say("show.moment.winner", { name: String(m.name) }), winner: true }; // prettier-ignore
  if (m.kind === "stat" && statOf(m.stat) !== null && num(m.value) !== null)
    return { ...m, headline: statWords(m.stat, m.value, say, m.headline).text };
  return m;
}

/** The story's lines in the screen's language. */
function worded(type: Show, part: Data, say: Say): Data {
  switch (type) {
    case "player_spotlight":
      return spotlight(part, say);
    case "stat_highlight":
      return { ...part, cards: list(part.cards).map((c) => statCard(c, say)) };
    case "rivalry": {
      const [a, b] = [num((part.a as Data | undefined)?.wins), num((part.b as Data | undefined)?.wins)]; // prettier-ignore
      return a === null || b === null
        ? part
        : { ...part, text: say("show.rivalry.line", { a, b }) };
    }
    case "climber": {
      const [before, after] = [num(part.before), num(part.after)];
      if (before === null || after === null) return part;
      return { ...part, text: say("show.climber.line", { before: placeIn(before, say.lang), after: placeIn(after, say.lang) }) }; // prettier-ignore
    }
    case "session_recap":
      return recap(part, say);
    case "best_moments":
      return { ...part, moments: list(part.moments).map((m) => moment(m, say)) };
  }
}

/** A story widget's fields, null with nothing to show, undefined for any other type. */
export function showFields(
  type: string,
  feed: TourneyFeed | null,
  say: Say = words(),
): Data | null | undefined {
  if (!isShow(type)) return undefined;
  const part = feed?.[FEEDS[type]] ?? null;
  if (part === null) return null;
  return { ...worded(type, part, say), title: say(TITLES[type]) };
}
