/**
 * History in the organiser's words (#1705, from #1615): the source, the row's action, why it came
 * and how it ended. The rows, the API and the CSV keep the stored keys and texts; only the page
 * reads them out.
 */
import type { Class } from "./arbiter.js";
import { CLASS_NAMES } from "./plain-names.js";
import { capital, eventWords } from "./story/words.js";

export const ORIGIN_WORDS: Record<string, string> = {
  rule: "Built-in rule",
  crew: "Crew",
  emergency: "Emergency",
  module: "Another part of the platform",
};

/** Every action a row can carry (history.ts's ACTIONS), as the Outcome filter and the row say it. */
export const ACTION_WORDS: Record<string, string> = {
  started: "Started",
  refused: "Not started",
  placed: "On screen",
  hidden: "Hidden",
  queued: "Waiting",
  back: "Back on screen",
  stepped_down: "Made room",
  changed: "Changed",
  ended: "Ended",
  moved: "Moved",
  round_started: "Round played",
  round_skipped: "Round skipped",
  loop_ended: "Loop ended",
  not_fired: "Did not fire",
};

/** How a moment ended (engine.ts's END_REASONS); any other outcome is already words. */
const END_WORDS: Record<string, string> = {
  expired: "Its time was up",
  cleared: "Ended by hand",
  preempted: "Pushed out",
  source_ended: "Its source ended",
  stale: "Waited too long",
};

const COUNT_WORDS: Record<string, string> = {
  online: "People online",
  checkins: "Check-ins",
  photos: "Photos",
};

const CLOCK_WORDS: Record<string, string> = {
  daily: "every day at",
  once: "once at",
  every: "every",
  event_start: "the event starts",
  event_end: "the event ends",
};

export const actionWords = (a: string): string => ACTION_WORDS[a] ?? a.replaceAll("_", " ");
export const originWords = (o: string): string => ORIGIN_WORDS[o] ?? o;
export const outcomeWords = (o: string): string => END_WORDS[o] ?? o;

/**
 * A row's stored why in words: "rule: tournament.match.called" reads "Built-in rule · A match is
 * called"; a story's "event: …", "item: …", "clock: …", "scene …" and "milestone: …" read as what
 * started it; "Demo Crew · spotlight" names the class. A why it does not know stays as it is.
 */
export function whyWords(why: string, scene: (key: string) => string = (k) => k): string {
  const after = (prefix: string) => why.slice(prefix.length).trim();
  if (why.startsWith("rule: ")) return `Built-in rule · ${capital(eventWords(after("rule: ")))}`;
  if (why.startsWith("event: ")) return capital(eventWords(after("event: ")));
  if (why.startsWith("module: ")) return `From ${capital(after("module: "))}`;
  const item = /^item: (.*) \((start|end)\)$/.exec(why);
  if (item !== null)
    return `Run of show: ${item[1] ?? ""} ${item[2] === "start" ? "starts" : "ends"}`;
  const clock = /^clock: (\w+)\s*(.*)$/.exec(why);
  if (clock !== null) {
    const words = CLOCK_WORDS[clock[1] ?? ""] ?? clock[1] ?? "";
    return capital(`${words} ${clock[2] ?? ""}`.trim());
  }
  // The zone is the row's own column.
  const entered = /^scene (\S+) (enters|leaves) on \S+$/.exec(why);
  if (entered !== null) return `A zone ${entered[2] ?? ""} ${scene(entered[1] ?? "")}`;
  const mark = /^milestone: (\w+) (\d+)$/.exec(why);
  if (mark !== null)
    return `${COUNT_WORDS[mark[1] ?? ""] ?? capital(mark[1] ?? "")} reach ${mark[2] ?? ""}`;
  const by = /^(.*) · (\w+)$/.exec(why);
  const named = by === null ? undefined : CLASS_NAMES[by[2] as Class];
  if (by !== null && named !== undefined) return `${by[1] ?? ""} · ${named}`;
  return why;
}
