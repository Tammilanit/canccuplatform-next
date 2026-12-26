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

/**
 * A claim as the screen shows it in `lang`: a removed player's name said, and a winner card's
 * word after its points, one or many (Moments sends the number alone).
 */
export function spokenClaim(o: Override, lang: Language = "en"): Override {
  const points = o.content.points;
  const content =
    o.template === "winner_card" && typeof points === "number"
      ? { ...o.content, points_word: words(lang)("winner.points_n", { n: points }) }
      : o.content;
  return lang === "en" && content === o.content ? o : { ...o, content: removedIn(content, lang) };
}
