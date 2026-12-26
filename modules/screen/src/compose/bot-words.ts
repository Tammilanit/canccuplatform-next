/**
 * The bot's boxes in the event's language (#1606). Their views are read and kept once for every
 * zone (content.ts) in the server's own `HH:MM` and English, so a zone says them in its language
 * as it draws them.
 */
import type { Language } from "@lanstage/kit/i18n";
import { localPeak, words } from "./words.js";

type View = Record<string, unknown>;

/** Right now (`stats`): its peaks' times and the rush's words. */
export function statsIn(view: View | null, lang: Language = "en"): View | null {
  if (view === null || lang === "en") return view;
  const out: View = { ...view };
  for (const key of ["online_peak", "in_voice_peak"]) if (key in out) out[key] = localPeak(out[key], lang); // prettier-ignore
  const rush = out.rush as { by?: unknown; minutes?: unknown } | undefined;
  if (typeof rush?.by === "number" && typeof rush.minutes === "number")
    out.rush = { ...rush, text: words(lang)("stats.rush", { by: rush.by, minutes: rush.minutes }) };
  return out;
}

/** The top games: each game's "peak: 7 players". */
export function topGamesIn(view: View | null, lang: Language = "en"): View | null {
  if (view === null || lang === "en" || !Array.isArray(view.games)) return view;
  const say = words(lang);
  const games = (view.games as View[]).map(
    (g) =>
    typeof g.peak_players === "number" ? { ...g, peak_text: say("top_games.peak", { n: g.peak_players }) } : g, // prettier-ignore
  );
  return { ...view, games };
}
