/**
 * The crew's side of the test run (#1041): the calls the crew pages make (pages/ops.ts,
 * pages/setup.ts, pages/scoring.ts, pages/standings.ts), sent as the Test crew. Each looks first,
 * so a step the PO already took by hand on the crew page is not taken again.
 */
import type { RunMatch, RunView } from "../types.js";
import { singleMatchId } from "../views.js";
import { type Actor, type Answer, RouteRefused, ok } from "./actor.js";
import { type Look, type StepCtx, crewOf, memoOf, sessionTime } from "./ctx.js";

/** A step of the run or of one of its matches is behind us once done or not needed. */
export const stepDone = (steps: { step: string; state: string }[], step: string): boolean =>
  steps.some((s) => s.step === step && s.state !== "pending");

const IGNORED = new Set(["step_done", "step_not_needed"]);

/**
 * A button of the session's run (`path` under `/api/matches/runs/{run}/`). Someone else running
 * the run or the match (the PO on the crew page) is taken over for the simulator's own matches.
 */
export async function press(
  x: StepCtx,
  s: Look,
  path: string,
  o: { match?: string; body?: Record<string, unknown>; who?: Actor } = {},
): Promise<Answer> {
  const who = o.who ?? crewOf(x);
  const base = `/api/matches/runs/${s.run_id}/`;
  const send = () => who.call("POST", `${base}${path}`, o.body ?? {});
  let a = await send();
  if (a.status === 409 && codeOf(a) === "runner_elsewhere") {
    const runner = o.match === undefined ? "runner" : `matches/${o.match}/runner`;
    ok(await who.call("POST", `${base}${runner}`, { take_over: true }), `take over ${runner}`);
    a = await send();
  }
  if (a.status === 409 && IGNORED.has(codeOf(a))) return a;
  x.log(`crew: ${path}`);
  return ok(a, path);
}

const codeOf = (a: Answer): string => (a.body.error as { code?: string } | undefined)?.code ?? "";

export interface SessionSpec {
  key: string;
  label: string;
  game: string;
  mode: "one_match" | "team_best_of_n" | "solo_rounds";
  /** Minutes from +0. */
  starts: number;
  closes: number;
  team_size?: number;
  template?: "single_elimination" | "double_elimination";
  best_of?: number;
  final_best_of?: number;
  match_minutes?: number;
  rounds?: number;
  is_final?: boolean;
}

/** `POST /api/tournament/sessions` in the Test Cup, as the set-up form sends it. */
export async function makeSession(x: StepCtx, spec: SessionSpec): Promise<Look["id"]> {
  const ids = memoOf<Record<string, string>>(x, "sessions", {});
  const known = ids[spec.key];
  if (known !== undefined) return known;
  const { key, starts, closes, game, ...settings } = spec;
  const a = await crewOf(x).call("POST", "/api/tournament/sessions", {
    ...settings,
    tournament_id: x.run.tournament_id,
    game: { id: null, name: game },
    starts_at: sessionTime(x, starts).toISOString(),
    registration_closes_at: sessionTime(x, closes).toISOString(),
    // An hour's slot: a session ends within it.
    ends_at: sessionTime(x, starts + 30).toISOString(),
  });
  const id = (ok(a, `make ${spec.label}`).body.session as { id: string }).id;
  ids[key] = id;
  x.log(`crew: made ${spec.label}`);
  return id;
}

export async function patchSession(x: StepCtx, s: Look, body: Record<string, unknown>) {
  ok(await crewOf(x).call("PATCH", `/api/tournament/sessions/${s.id}`, body), "change session");
  x.log(`crew: changed ${s.label}`);
}

/** Closes sign-up now (the crew's button), unless it is closed already. */
export async function closeSignUp(x: StepCtx, s: Look): Promise<void> {
  if (s.status !== "registration_open" && s.status !== "scheduled") return;
  const a = await crewOf(x).call("POST", `/api/tournament/sessions/${s.id}/registration/close`, {});
  if (a.status !== 409) ok(a, "close sign-up");
}

/** The lobby, as the schedule opens it `lobby_minutes` before the start. */
export async function openLobby(x: StepCtx, s: Look, run: RunView): Promise<void> {
  if (stepDone(run.steps, "lock_and_start")) return;
  await x.matches.lobby(x.tenant, s.run_id, `test-run-lobby-${s.run_id}`);
}

export async function acceptJoins(x: StepCtx, s: Look): Promise<number> {
  const crew = crewOf(x);
  const list = ok(await crew.call("GET", `/api/tournament/sessions/${s.id}/join-requests`), "join requests"); // prettier-ignore
  const pending = ((list.body.join_requests ?? []) as { id: string; state: string }[]).filter(
    (r) => r.state === "pending",
  );
  for (const r of pending)
    ok(
      await crew.call("POST", `/api/tournament/join-requests/${r.id}/decide`, { decision: "accept" }), // prettier-ignore
      "accept a join request",
    );
  return pending.length;
}

/** Balanced teams (the team maker's Build), then Make teams. */
export async function makeTeams(x: StepCtx, s: Look, run: RunView): Promise<void> {
  if (stepDone(run.steps, "make_teams")) return;
  if (run.teams.length === 0) await press(x, s, "teams/build", { body: { how: "balanced" } });
  await press(x, s, "steps/make_teams");
}

/** The tournament's match id of a run's match: a bracket's own, else the session's one match. */
export const scoringId = (s: Look, m: RunMatch): string =>
  bracketOf(s) ? m.id : singleMatchId(s.id);

export const bracketOf = (s: Look): boolean =>
  s.settings.template === "single_elimination" || s.settings.template === "double_elimination";

/** Games a result needs: a series to its wins, solo rounds each; one match none. */
function gamesNeeded(s: Look, m: RunMatch): number {
  if (s.mode === "solo_rounds") return Math.max(1, s.settings.rounds);
  if (s.mode !== "team_best_of_n") return 0;
  const bestOf = /final/i.test(m.label) ? s.settings.final_best_of : s.settings.best_of;
  return Math.ceil(Math.max(1, bestOf) / 2);
}

/**
 * The scoring page's work: the players' drafts saved and read, every open row decided (a player
 * missing from the screens is a no-show; an unlinked name or a walk-in is skipped), the result in
 * the order the shots were drawn, then Score ready.
 */
export async function settle(
  x: StepCtx,
  s: Look,
  m: RunMatch,
  order: string[],
  screens: string[],
): Promise<void> {
  const crew = crewOf(x);
  for (const id of screens) {
    await crew.call("POST", `/api/tournament/score-screens/${id}/decide`, { decision: "saved" });
    await crew.call("POST", `/api/tournament/score-screens/${id}/read`, {});
  }
  const base = `/api/tournament/sessions/${s.id}/matches/${scoringId(s, m)}/scoring`;
  const sheet = ok(await crew.call("GET", base), "the scoring sheet").body;
  const rows: Record<string, { status: string }> = {};
  for (const r of (sheet.rows ?? []) as { key: string; open: boolean }[])
    if (r.open) rows[r.key] = { status: r.key.startsWith("e:") ? "no_show" : "skip" };
  const placed = order.length > 0 ? order : m.sides.map((side) => side.side_id);
  const games = gamesNeeded(s, m);
  ok(
    await crew.call("PUT", base, {
      placed,
      rows,
      ...(games > 0 ? { games: Array.from({ length: games }, () => placed) } : {}),
    }),
    "the scoring decisions",
  );
  const ready = await crew.call("POST", `${base}/ready`, {});
  if (ready.status === 409 && codeOf(ready) === "match_scored") return;
  ok(ready, "Score ready");
  x.log(`crew: Score ready for ${s.label} ${m.label}`);
}

/** Refused routes that mean "not yet" (the module has not heard back from matches). */
export const notYet = (err: unknown): boolean =>
  err instanceof RouteRefused && ["match_not_started", "step_out_of_order"].includes(err.code);
