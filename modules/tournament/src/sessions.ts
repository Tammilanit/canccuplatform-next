/**
 * A session's life on the lead's side (contracts/tournament.md, Sessions): made with its run in
 * matches, changed until Lock, removed before it starts; and the run's entrants kept in step with
 * the sign-ups.
 */
import { saveScreenFields, screenFieldsIn, screenFieldsOf } from "./screen-window.js";
import type { ScreenFields } from "./screen-window.js";
import type { SqlClient } from "@canccu/kit";
import { conflict, invalid } from "./errors.js";
import { NO_ART, keepArt, storedArt } from "./game-art.js";
import type { ArtFiles } from "./game-art.js";
import { resolveGame } from "./games.js";
import type { GameIn, GameOut } from "./games.js";
import type { AppDeps } from "./http.js";
import { runBody, runSettings } from "./settings.js";
import { DEFAULT_SETTINGS, newId, remember } from "./store.js";
import type { Work } from "./store.js";
import type { Mode, Person, RunSettings, RunView, SessionRow, Status } from "./types.js";
import { httpsLink, nullableStr, str, time, int } from "./validate.js";
import type { Body } from "./validate.js";
import { isBracket, singleMatchId } from "./views.js";

const MINUTE = 60_000;
/** Sign-up closes this long before the start unless the lead says otherwise (O3). */
export const CLOSE_BEFORE_MINUTES = 30;

export function gameOf(b: Body): GameIn {
  const g = b.game;
  if (typeof g !== "object" || g === null || Array.isArray(g))
    throw invalid("game", "must be {id, name}");
  const game = g as Body;
  const id = nullableStr(game, "id", 100) ?? null;
  return {
    id,
    // A catalogue game's name is the catalogue's.
    name: id !== null && game.name === undefined ? "" : (str(game, "name", { max: 100 }) as string),
    art_url: null,
    art_link: nullableStr(game, "art", 500) ?? null,
  };
}

export interface Times {
  starts_at: Date;
  registration_opens_at: Date | null;
  registration_closes_at: Date;
  ends_at: Date | null;
}

/** The times from `b` on top of `base`: opens < closes ≤ starts < ends. */
export function timesOf(b: Body, base?: Times): Times {
  const starts = time(b, "starts_at", { optional: base !== undefined }) ?? base?.starts_at;
  if (starts === undefined) throw invalid("starts_at", "is required");
  const closes =
    time(b, "registration_closes_at", { optional: true }) ??
    base?.registration_closes_at ??
    new Date(starts.getTime() - CLOSE_BEFORE_MINUTES * MINUTE);
  const opens = time(b, "registration_opens_at", { optional: true, nullable: true });
  const ends = time(b, "ends_at", { optional: true, nullable: true });
  const t: Times = {
    starts_at: starts,
    registration_opens_at: opens === undefined ? (base?.registration_opens_at ?? null) : opens,
    registration_closes_at: closes,
    ends_at: ends === undefined ? (base?.ends_at ?? null) : ends,
  };
  if (t.registration_closes_at > t.starts_at)
    throw invalid("registration_closes_at", "must not be after starts_at");
  if (t.ends_at !== null && t.ends_at <= t.starts_at)
    throw invalid("ends_at", "must be after starts_at");
  if (t.registration_opens_at !== null && t.registration_opens_at >= t.registration_closes_at)
    throw invalid("registration_opens_at", "must be before registration_closes_at");
  return t;
}

/** Where the schedule puts a session that has not started, at `now`. */
export function plannedStatus(t: Times, now: Date): Status {
  if (t.registration_opens_at !== null && t.registration_opens_at > now) return "scheduled";
  return t.registration_closes_at > now ? "registration_open" : "registration_closed";
}

/** The session's own part of its name ("5v5"); empty for the game's name alone. */
function labelOf(b: Body, base: string): string {
  const v = b.label;
  if (v === undefined || v === null) return v === null ? "" : base;
  if (typeof v !== "string" || v.length > 60) throw invalid("label", "at most 60 characters");
  return v.trim();
}

const placesOf = (b: Body, base: number | null): number | null =>
  b.places === undefined || b.places === null
    ? b.places === null
      ? null
      : base
    : int(b, "places", 1, 1024);

/** The default tournament, made with the first session that names none (P8). */
export async function defaultTournament(c: SqlClient, now: Date): Promise<string> {
  const { rows } = await c.query(`SELECT id FROM tournament_tournaments WHERE is_default`, []);
  const found = (rows[0] as { id: string } | undefined)?.id;
  if (found !== undefined) return found;
  const id = newId("tn");
  await c.query(
    `INSERT INTO tournament_tournaments (id, name, is_default, settings, created_at) VALUES ($1, 'Tournament', true, $2, $3)`,
    [id, JSON.stringify(DEFAULT_SETTINGS), now],
  );
  return id;
}

/** Keeps the run as matches answered it, unless a newer one is already here (E12). */
export async function keepRun(c: SqlClient, sessionId: string, run: RunView): Promise<void> {
  await c.query(
    `UPDATE tournament_sessions SET run = $2, run_revision = $3 WHERE id = $1 AND run_revision < $3`,
    [sessionId, JSON.stringify(run), run.revision],
  );
}

export interface NewSession {
  id: string;
  tournament_id: string;
  game: GameOut;
  label: string;
  places: number | null;
  times: Times;
  is_final: boolean;
  mode: Mode;
  settings: RunSettings;
  show_preset: string | null;
  instructions_url: string | null;
  /** The screens' two (#1089, screen-window.ts). */
  screen: ScreenFields;
}

/** The session `b` adds, with its game resolved before the write (its art is read before it too). */
export function readNewSession(
  game: GameOut,
  b: Body,
  tournamentId: string,
  id: string,
): NewSession {
  const isFinal = b.is_final === true;
  const { mode, settings } = runSettings(b, isFinal);
  return {
    id,
    tournament_id: tournamentId,
    game,
    label: labelOf(b, ""),
    places: placesOf(b, null),
    times: timesOf(b),
    is_final: isFinal,
    mode,
    settings,
    show_preset: nullableStr(b, "show_preset", 60) ?? null,
    instructions_url: httpsLink(b, "instructions_url", 500) ?? null,
    screen: screenFieldsOf(b),
  };
}

/** Makes the session's run in matches, then the session (its events are the caller's). */
export async function insertSession(
  deps: AppDeps,
  c: SqlClient,
  tenant: string,
  n: NewSession,
  runKey: string,
  files: ArtFiles,
): Promise<void> {
  const run = await deps.matches.create(
    tenant,
    {
      purpose: "tournament_session",
      owner_id: n.id,
      game: { id: n.game.id, name: n.game.name },
      ...runBody(n.mode, n.settings),
      entrants: [],
    },
    runKey,
  );
  const now = deps.now();
  const art = await keepArt(deps, c, files, n.game.art_url, NO_ART);
  await c.query(
    `INSERT INTO tournament_sessions (id, tournament_id, game_id, game_name, label, places, starts_at,
       registration_opens_at, registration_closes_at, ends_at, status, is_final, mode, settings,
       show_preset, run_id, run, run_revision, revision, created_at, game_art_url, game_art_file,
       game_art_bytes, game_art_source, instructions_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, 0, $19,
       $20, $21, $22, $23, $24)`,
    [
      n.id,
      n.tournament_id,
      n.game.id,
      n.game.name,
      n.label,
      n.places,
      n.times.starts_at,
      n.times.registration_opens_at,
      n.times.registration_closes_at,
      n.times.ends_at,
      plannedStatus(n.times, now),
      n.is_final,
      n.mode,
      JSON.stringify(n.settings),
      n.show_preset,
      run.id,
      JSON.stringify(run),
      run.revision,
      now,
      art.url,
      art.file,
      art.bytes,
      art.source,
      n.instructions_url,
    ],
  );
  await saveScreenFields(c, n.id, n.screen);
  if (!isBracket({ settings: n.settings } as SessionRow)) {
    await c.query(`INSERT INTO tournament_matches (session_id, id, label) VALUES ($1, $2, $3)`, [
      n.id,
      singleMatchId(n.id),
      n.game.name,
    ]);
  }
}

/** jsonb keeps keys in its own order, so settings compare field by field. */
const sameSettings = (a: RunSettings, b: RunSettings): boolean =>
  (Object.keys(a) as (keyof RunSettings)[]).every((k) => a[k] === b[k]);

export const lockedNow = (s: SessionRow): boolean =>
  s.status === "running" ||
  s.status === "finished" ||
  s.status === "cancelled" ||
  (s.run !== null && s.run.state !== "setup");

/**
 * The game a change of `s` sends, resolved before the write (its art is read before it too);
 * null when the change sends no game.
 */
export async function changedGame(
  deps: AppDeps,
  host: string,
  b: Body,
  s: SessionRow,
): Promise<GameOut | null> {
  if (b.game === undefined) return null;
  return resolveGame(deps, host, gameOf(b), {
    id: s.game_id,
    name: s.game_name,
    art_url: s.game_art_url,
  });
}

/** The lead's change: times, place, preset and instructions any time; game, mode and settings until Lock. */
export async function changeSession(
  deps: AppDeps,
  w: Work,
  tenant: string,
  sent: GameOut | null,
  b: Body,
  runKey: string,
  files: ArtFiles,
): Promise<string[]> {
  const s = w.l.s;
  const changed = new Set<string>();
  const times = timesOf(b, s);
  for (const k of [
    "starts_at",
    "registration_opens_at",
    "registration_closes_at",
    "ends_at",
  ] as const) {
    if (String(times[k]) !== String(s[k])) changed.add(k);
  }
  const next = runSettings(b, s.is_final, { mode: s.mode, settings: s.settings });
  if (next.mode !== s.mode) changed.add("mode");
  if (!sameSettings(next.settings, s.settings)) changed.add("settings");
  const game: GameOut = sent ?? { id: s.game_id, name: s.game_name, art_url: s.game_art_url };
  // The same link pasted again is no change: the stored art_url is our copy of it (as keepArt sees).
  const sameArt =
    game.art_url === s.game_art_url || (!!s.game_art_file && game.art_url === s.game_art_source);
  if (game.id !== s.game_id || game.name !== s.game_name || !sameArt) changed.add("game");
  // A link kept when its copy failed is copied now, also on a locked session: no change of game.
  const art = await keepArt(deps, w.c, files, game.art_url, storedArt(s));
  // The Set up page sends the whole form, so only a real change of game, mode or settings is refused.
  if ((changed.has("mode") || changed.has("settings") || changed.has("game")) && lockedNow(s))
    throw conflict("session_locked", "The session is locked.");
  const label = labelOf(b, s.label);
  if (label !== s.label) changed.add("label");
  const places = placesOf(b, s.places);
  const preset =
    b.show_preset === undefined ? s.show_preset : (nullableStr(b, "show_preset", 60) ?? null);
  const instructions =
    b.instructions_url === undefined
      ? s.instructions_url
      : (httpsLink(b, "instructions_url", 500) ?? null);
  const place = b.where === undefined ? s.place : (nullableStr(b, "where", 60) ?? null);
  const lobby = b.lobby_id === undefined ? s.lobby_id : (nullableStr(b, "lobby_id", 60) ?? null);
  for (const [k, a, z] of [
    ["places", places, s.places],
    ["show_preset", preset, s.show_preset],
    ["instructions_url", instructions, s.instructions_url],
    ["where", place, s.place],
    ["lobby_id", lobby, s.lobby_id],
  ] as const)
    if (a !== z) changed.add(k);
  const kept = screenFieldsIn(s);
  for (const k of await saveScreenFields(w.c, s.id, screenFieldsOf(b, kept), kept)) changed.add(k);
  if (changed.has("mode") || changed.has("settings") || changed.has("game")) {
    const run = await deps.matches.change(
      tenant,
      s.run_id,
      { game: { id: game.id, name: game.name }, ...runBody(next.mode, next.settings) },
      runKey,
    );
    await keepRun(w.c, s.id, run);
  }
  await w.c.query(
    `UPDATE tournament_sessions SET starts_at = $2, registration_opens_at = $3, registration_closes_at = $4,
       ends_at = $5, mode = $6, settings = $7, game_id = $8, game_name = $9, label = $10, places = $11,
       show_preset = $12, place = $13, lobby_id = $14, game_art_url = $15, game_art_file = $16,
       game_art_bytes = $17, game_art_source = $18, instructions_url = $19 WHERE id = $1`,
    [
      s.id,
      times.starts_at,
      times.registration_opens_at,
      times.registration_closes_at,
      times.ends_at,
      next.mode,
      JSON.stringify(next.settings),
      game.id,
      game.name,
      label,
      places,
      preset,
      place,
      lobby,
      art.url,
      art.file,
      art.bytes,
      art.source,
      instructions,
    ],
  );
  // A session without a bracket is one match, made with it: the format's change adds or drops it.
  const wasBracket = isBracket(s);
  const nowBracket = isBracket({ settings: next.settings } as SessionRow);
  if (wasBracket && !nowBracket)
    await w.c.query(
      `INSERT INTO tournament_matches (session_id, id, label) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [s.id, singleMatchId(s.id), game.name],
    );
  else if (!wasBracket && nowBracket)
    await w.c.query(`DELETE FROM tournament_matches WHERE session_id = $1 AND id = $2`, [
      s.id,
      singleMatchId(s.id),
    ]);
  if (changed.has("game"))
    await w.c.query(`UPDATE tournament_matches SET label = $2 WHERE id = $1`, [
      singleMatchId(s.id),
      game.name,
    ]);
  const list = [...changed].sort();
  if (list.length > 0) {
    await remember(w.c, {
      tournament_id: s.tournament_id,
      session_id: s.id,
      action: "session.changed",
      actor: w.actor,
      at: w.now,
      data: { changed: list },
    });
    w.emit("tournament.session.changed", () => ({ changed: list, actor_user_id: w.actor.user_id }));
  }
  return list;
}

/** The run's entrants as the sign-ups are now (latecomers until Lock). */
export async function syncEntrants(
  deps: AppDeps,
  w: Work,
  tenant: string,
  runKey: string,
): Promise<void> {
  const { rows } = await w.c.query(
    `SELECT user_id, discord_user_id, name FROM tournament_registrations WHERE session_id = $1 ORDER BY registered_at, user_id`,
    [w.l.s.id],
  );
  const run = await deps.matches.entrants(
    tenant,
    w.l.s.run_id,
    rows as unknown as Person[],
    runKey,
  );
  await keepRun(w.c, w.l.s.id, run);
}
