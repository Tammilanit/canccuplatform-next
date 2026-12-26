/**
 * What the screens show of other modules in the event's language, beyond their parts (#1648): a
 * removed player's placeholder name and a winner card's points word. The tournament and the
 * matches module write a person removed for privacy as "Removed player" (or "Removed player 2"
 * for an in-game name; contracts/tournament.md, Privacy), into its read and its events, so Moments'
 * claims carry it too: Screen says it in its event's language, wherever it stands.
 */
import type { Language } from "@lanstage/kit/i18n";
import type { Override } from "./claims.js";
import { words } from "./words.js";

const REMOVED = /\bRemoved player\b/g;

const initial = (name: string) => Array.from(name.trim())[0]?.toUpperCase() ?? "?";

/** `v` with every "Removed player" said in `lang`, a renamed name's initial with it. */
export function removedIn<T>(v: T, lang: Language = "en"): T {
  if (lang === "en") return v;
  const name = words(lang)("tourney.removed_player");
  const walk = (x: unknown): unknown => {
    if (typeof x === "string") return x.includes("Removed player") ? x.replace(REMOVED, name) : x;
    if (Array.isArray(x)) return x.map(walk);
    if (x === null || typeof x !== "object") return x;
    const out = Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]));
    const was = (x as Record<string, unknown>).name;
    if (typeof was === "string" && was !== out.name && typeof out.initial === "string")
      out.initial = initial(String(out.name));
    return out;
  };
  return walk(v) as T;
}

/** A claim's or a step's content with a winner card's word after its points, one or many. */
function withPointsWord(template: string, content: Record<string, unknown>, lang: Language) {
  const points = content.points;
  return template === "winner_card" && typeof points === "number"
    ? { ...content, points_word: words(lang)("winner.points_n", { n: points }) }
    : content;
}

/**
 * A claim as the screen shows it in `lang`: a removed player's name said, and a winner card's
 * word after its points, one or many (Moments sends the number alone). A storyboard's steps
 * replace the claim's content while they run (contracts/screen.md), so they get the same.
 */
export function spokenClaim(o: Override, lang: Language = "en"): Override {
  const content = withPointsWord(o.template, o.content, lang);
  let changed = content !== o.content;
  const steps = o.steps?.map((s) => {
    const c = withPointsWord(s.template, s.content, lang);
    if (c === s.content && lang === "en") return s;
    changed = true;
    return { ...s, content: removedIn(c, lang) };
  });
  if (lang === "en" && !changed) return o;
  return { ...o, content: removedIn(content, lang), steps: steps ?? o.steps };
}
