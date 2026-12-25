/**
 * The surge rule (contracts/games.md, Surges; U4 B): pure, so the live minute (surges.ts) and the
 * 24-hour preview (O2) replay the same minutes the same way.
 */

/** The rise counts from the lowest of the minutes this far back. */
export const RISE_WINDOW_MS = 10 * 60_000;
/** Minutes in a row below the threshold that end a surge. */
export const BELOW_TO_END = 2;

export interface SurgeRule {
  /** `surges`: off, nothing new starts; a surge on still ends by the rule. */
  on: boolean;
  threshold: number;
  /** `surge_rise`; 0 is off, the level rule alone. */
  rise: number;
  cooldownMinutes: number;
}

/** One counted minute: players per active game; a game absent had nobody. */
export interface Minute {
  at: number;
  counts: Map<string, number>;
}

export interface Surge {
  game_id: string;
  started_at: number;
  ended_at: number | null;
  players: number;
  /** Minutes in a row below the threshold, while it is on. */
  below: number;
}

/** The surges that still matter: those on, and those whose cool-down may still hold. */
export interface SurgeState {
  surges: Surge[];
}

export interface StepResult {
  state: SurgeState;
  started: { game_id: string; players: number }[];
  ended: { game_id: string; players: number }[];
}

/** Each game's last un-ignore: its minutes before it were counted without it (#1590). */
export type Since = ReadonlyMap<string, number>;

/**
 * One minute through the rule. `history` is the minutes counted before `now` (only those of the
 * last 10 minutes are read). A gap in the counts (E3) neither starts nor ends anything: the end
 * needs counted minutes below, and with no minute to rise from (none counted, or none counting
 * the game) nothing starts. From a game's time in `since` on, its rise grounds only on minutes
 * from its first counted minute after that time: it was ignored before, so its players were not
 * counted, not 0, and the bot's copy of the entries may still miss it for a minute or so after
 * (contracts/bot.md). Minutes before that time keep their whole window, so a replay keeps a
 * surge from before the ignore.
 */
export function step(
  rule: SurgeRule,
  history: Minute[],
  now: Minute,
  state: SurgeState,
  since: Since = new Map(),
): StepResult {
  const started: StepResult["started"] = [];
  const ended: StepResult["ended"] = [];
  const surges = state.surges.map((s) => ({ ...s }));
  for (const s of surges) {
    if (s.ended_at !== null) continue;
    const players = now.counts.get(s.game_id) ?? 0;
    s.below = players < rule.threshold ? s.below + 1 : 0;
    if (s.below >= BELOW_TO_END) {
      s.ended_at = now.at;
      ended.push({ game_id: s.game_id, players });
    }
  }
  if (rule.on) {
    const window = history.filter((m) => m.at < now.at && m.at >= now.at - RISE_WINDOW_MS);
    for (const [game, players] of [...now.counts].sort(([a], [b]) => a.localeCompare(b))) {
      if (players < rule.threshold) continue;
      const cooling = surges.some(
        (s) =>
          s.game_id === game &&
          (s.ended_at === null || now.at - s.started_at < rule.cooldownMinutes * 60_000),
      );
      if (cooling) continue;
      if (rule.rise > 0) {
        const ground = groundOf(window, game, now.at, since.get(game));
        // A game counted in none of these minutes (just un-ignored, say) has nothing to rise
        // from: its first counted minute is no rise, so no false "is hot" push.
        if (!ground.some((m) => m.counts.has(game))) continue;
        const low = Math.min(...ground.map((m) => m.counts.get(game) ?? 0));
        if (players - low < rule.rise) continue;
      }
      surges.push({ game_id: game, started_at: now.at, ended_at: null, players, below: 0 });
      started.push({ game_id: game, players });
    }
  }
  return { state: { surges }, started, ended };
}

/** The minutes `game`'s rise at `at` grounds on, after an un-ignore at `unignored` (step). */
function groundOf(window: Minute[], game: string, at: number, unignored?: number): Minute[] {
  if (unignored === undefined || at < unignored) return window;
  const counted = window.filter((m) => m.at >= unignored && m.counts.has(game));
  if (counted.length === 0) return [];
  const first = Math.min(...counted.map((m) => m.at));
  return window.filter((m) => m.at >= first);
}

export interface ReplayedSurge {
  game_id: string;
  started_at: number;
  ended_at: number | null;
  players: number;
}

/** Every surge `minutes` (oldest first) would have made under `rule`, from a quiet start. */
export function replay(
  rule: SurgeRule,
  minutes: Minute[],
  since: Since = new Map(),
): ReplayedSurge[] {
  let state: SurgeState = { surges: [] };
  const window: Minute[] = [];
  for (const m of minutes) {
    while (window.length > 0 && (window[0] as Minute).at < m.at - RISE_WINDOW_MS) window.shift();
    state = step(rule, window, m, state, since).state;
    window.push(m);
  }
  return state.surges.map(({ game_id, started_at, ended_at, players }) => ({
    game_id,
    started_at,
    ended_at,
    players,
  }));
}
