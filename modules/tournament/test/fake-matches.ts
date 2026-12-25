/**
 * A fake matches for the tournament's tests: the owner's API kept in memory as
 * contracts/matches.md says, and the run's `matches.*` events played to the tournament's
 * consumer on the test's word (lock, a round, a match scored, Score ready). The real module has
 * its own tests; this one checks what the tournament makes of its answers and events.
 */
import { KitError } from "@lanstage/kit";
import type { Event } from "@lanstage/kit";
import { deliverAs, tenantEvent } from "@lanstage/kit/testing";
import { handleMatchesEvent } from "../src/derive.js";
import { decideMatch, placesFromGames, refusedGame } from "./fake-games.js";
import { FakeScreenshots, type Shot } from "./fake-screenshots.js";
import { playStep } from "./fake-steps.js";
import { matchesUnavailable } from "../src/errors.js";
import type { AppDeps } from "../src/http.js";
import type { AsPerson, CrewAnswer, MatchesClient } from "../src/matches-client.js";
import type { Person, RunMatch, RunView } from "../src/types.js";

const STEPS = [
  "move_to_lobby",
  "take_roster",
  "make_teams",
  "announce",
  "lock_and_start",
  "start_scoring",
  "score_ready",
];

export interface CrewCall {
  who: AsPerson;
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
  key: string | undefined;
}

export class FakeMatches implements MatchesClient {
  runs = new Map<string, RunView>();
  /** Calls by name, with the idempotency keys they carried. */
  calls: { call: string; run: string | null; key: string | undefined; body?: unknown }[] = [];
  crewCalls: CrewCall[] = [];
  /** The answer the next crew call gets, else 200 with the run. */
  crewAnswer: CrewAnswer | null = null;
  down = false;
  /** After a `lost` Score ready, the next n run reads fail too, as a matches blip would. */
  readFailsAfterLost = 0;
  private runReadFails = 0;
  /** Roster snapshots by run, as `GET …/rosters` answers them. */
  rosters = new Map<string, Record<string, unknown>[]>();
  /** Score screenshots, their decisions and faults (fake-screenshots.ts). */
  readonly shots = new FakeScreenshots();
  get screenshots(): Shot[] {
    return this.shots.list;
  }
  /** Every crew call answers 503, as a matches outage would. */
  crewDown = false;
  /** The crew's run buttons are played, not only answered (fake-steps.ts). */
  playsSteps = false;
  private n = 0;
  private keys = new Map<string, RunView>();
  deps: AppDeps | null = null;

  private check(): void {
    if (this.down) throw matchesUnavailable("down");
  }

  private must(id: string): RunView {
    const r = this.runs.get(id);
    if (r === undefined) throw new Error(`no run ${id}`);
    return r;
  }

  private entrantsOf(run: RunView | null, people: Person[]) {
    return people.map((p) => {
      const kept = run?.entrants.find((e) => e.user_id !== null && e.user_id === p.user_id);
      return { ...p, id: kept?.id ?? `en_${String(++this.n)}` };
    });
  }

  create(_tenant: string, body: Record<string, unknown>, key: string): Promise<RunView> {
    this.check();
    this.calls.push({ call: "create", run: null, key, body });
    const again = this.keys.get(key);
    if (again !== undefined) return Promise.resolve(again);
    const settings = body;
    const solo = (settings.team_size ?? 1) === 1;
    const run: RunView = {
      id: `run_${String(++this.n)}`,
      owner: { module: "tournament", id: body.owner_id as string },
      game: body.game as { id: string | null; name: string },
      mode: body.mode as RunView["mode"],
      settings,
      state: "setup",
      runner: null,
      steps: STEPS.map((step) => ({
        step,
        state: solo && (step === "make_teams" || step === "announce") ? "not_needed" : "pending",
        taken_by: null,
        taken_at: null,
        undoable: false,
      })),
      entrants: this.entrantsOf(null, (body.entrants as Person[] | undefined) ?? []),
      teams: [],
      leftovers: [],
      keep_apart: [],
      rounds: [],
      matches: [],
      next_round_open: false,
      rooms: [],
      requests: [],
      placements: null,
      delay_minutes: 0,
      revision: 1,
    };
    this.runs.set(run.id, run);
    this.keys.set(key, run);
    return Promise.resolve(structuredClone(run));
  }

  change(_t: string, id: string, body: Record<string, unknown>, key: string): Promise<RunView> {
    this.check();
    this.calls.push({ call: "change", run: id, key, body });
    const run = this.must(id);
    if (run.state !== "setup") return Promise.reject(conflict("run_locked"));
    const { mode, game, ...settings } = body;
    if (mode !== undefined) run.mode = mode as RunView["mode"];
    if (game !== undefined) run.game = game as RunView["game"];
    run.settings = { ...run.settings, ...settings };
    run.revision += 1;
    return Promise.resolve(structuredClone(run));
  }

  entrants(_t: string, id: string, people: Person[], key: string): Promise<RunView> {
    this.check();
    this.calls.push({ call: "entrants", run: id, key, body: people });
    const run = this.must(id);
    if (run.state !== "setup") return Promise.reject(conflict("run_locked"));
    run.entrants = this.entrantsOf(run, people);
    run.revision += 1;
    return Promise.resolve(structuredClone(run));
  }

  lobby(_t: string, id: string, key: string): Promise<RunView> {
    this.check();
    this.calls.push({ call: "lobby", run: id, key });
    return Promise.resolve(structuredClone(this.must(id)));
  }

  cancel(_t: string, id: string, reason: string | null, key: string): Promise<RunView> {
    this.check();
    this.calls.push({ call: "cancel", run: id, key, body: { reason } });
    const run = this.must(id);
    if (run.state === "cancelled") return Promise.reject(conflict("run_cancelled"));
    if (run.state === "done") return Promise.reject(conflict("run_settled"));
    run.state = "cancelled";
    run.revision += 1;
    return Promise.resolve(structuredClone(run));
  }

  // Rejects, as the HTTP client does: a caller's .catch sees matches down.
  run(_t: string, id: string): Promise<RunView> {
    return Promise.resolve().then(() => {
      this.check();
      if (this.runReadFails > 0) {
        this.runReadFails -= 1;
        throw matchesUnavailable("blip");
      }
      return structuredClone(this.must(id));
    });
  }

  preview(_t: string, id: string, sizes: number[]): Promise<Record<string, unknown>> {
    this.check();
    const run = this.must(id);
    const n = run.entrants.length;
    return Promise.resolve({
      players: n,
      sizes: sizes.map((s) => ({
        team_size: s,
        teams: Math.floor(n / s),
        left_over: n % s,
        over_limit: Math.floor(n / s) > 8,
        formats: [
          {
            template: { kind: "single_elimination" },
            matches: Math.max(0, Math.floor(n / s) - 1),
            rounds: 2,
            byes: 0,
            estimated_minutes: 110,
          },
        ],
      })),
    });
  }

  asCrew(
    who: AsPerson,
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body: Record<string, unknown> | undefined,
    key: string | undefined,
  ): Promise<CrewAnswer> {
    this.crewCalls.push({ who, method, path, body, key });
    if (this.crewDown)
      return Promise.resolve({
        status: 503,
        body: { error: { code: "matches_unavailable", message: "Down." } },
      });
    const answer = this.crewAnswer;
    this.crewAnswer = null;
    if (answer !== null) return Promise.resolve(answer);
    if (method === "POST" && /\/screenshots(\/[^/]+\/decide)?(\?|$)/.test(path))
      return Promise.resolve(this.shots.answer(this.runs, who, path, body, key));
    if (method === "GET" && /\/screenshots$/.test(path))
      return Promise.resolve(this.shots.listed(path));
    const id = path.split("/")[0] ?? "";
    if (method === "GET" && path.endsWith("/rosters"))
      return Promise.resolve({ status: 200, body: { rosters: this.rosters.get(id) ?? [] } });
    if (method === "GET" && path.endsWith("/team-maker"))
      return Promise.resolve({
        status: 200,
        body: { strengths: {}, known: [], team_strengths: {}, suggested_apart: [] },
      });
    return this.results(who, method, path, body);
  }

  /** Makes the next bracket Score ready step fail once, as a matches outage would. */
  failScoreReady = false;
  /** The next Score ready step: refused (409), or taken with its answer lost (502). */
  scoreReadyFault: "refused" | "lost" | null = null;

  /** Screenshots, games and Score ready, as matches answers them (contracts/matches.md). */
  private async results(
    who: AsPerson,
    method: string,
    path: string,
    body: Record<string, unknown> | undefined,
  ): Promise<CrewAnswer> {
    const [id = "", ...rest] = path.split("/");
    const run = this.runs.get(id);
    const ok = (extra: Record<string, unknown> = {}) =>
      Promise.resolve({ status: 200, body: { run: structuredClone(run), ...extra } });
    if (run === undefined) return ok();
    const m = rest[0] === "matches" ? run.matches.find((x) => x.id === rest[1]) : undefined;
    const tail = rest.slice(m === undefined ? 0 : 2).join("/");
    const edit = /^games\/(\d+)$/.exec(tail);
    const game = (method === "POST" && tail === "games") || (method === "PUT" && edit !== null);
    if (m !== undefined && game) {
      const refused = refusedGame(run, m, this.sides(run).length, body?.result);
      if (refused !== null) return refused;
      const result = body?.result as string[];
      if (edit === null) m.games.push({ number: m.games.length + 1, result });
      const g = m.games.find((x) => x.number === Number(edit?.[1]));
      if (g !== undefined) g.result = result;
      decideMatch(run, m);
      return ok();
    }
    const fault = tail.endsWith("steps/score_ready") ? this.scoreReadyFault : null;
    if (fault !== null) this.scoreReadyFault = null;
    if (fault === "refused")
      return { status: 409, body: { error: { code: "not_ready", message: "Not yet." } } };
    const answer = async (done: Promise<void>) => {
      await done;
      if (fault === "lost") this.runReadFails = this.readFailsAfterLost;
      return fault === "lost"
        ? { status: 502, body: { error: { code: "matches_unavailable", message: "Lost." } } }
        : ok();
    };
    if (m !== undefined && method === "POST" && tail === "steps/score_ready") {
      if (this.failScoreReady) {
        this.failScoreReady = false;
        return {
          status: 502,
          body: { error: { code: "matches_unavailable", message: "Down." } },
        };
      }
      return answer(this.score(id, m.id));
    }
    if (method === "POST" && path === `${id}/steps/score_ready`)
      return answer(this.settle(id, placesFromGames(run, this.sides(run))));
    if (this.playsSteps && method === "POST") await playStep(this, run, m, tail);
    return ok();
  }

  // --- The run's events, played to the tournament's consumer ---

  async emit(id: string, type: string, extra: Record<string, unknown> = {}, tenant = "demo") {
    const run = this.must(id);
    const data = type.startsWith("matches.match.")
      ? { run_id: run.id, revision: run.revision, ...extra }
      : { run: structuredClone(run), ...extra };
    const event: Event = tenantEvent(tenant, type, data);
    await deliverAs((e) => handleMatchesEvent(this.deps as AppDeps, e), event);
    return event;
  }

  /** Teams of the run's entrants, in order, `size` each. */
  makeTeams(id: string, size: number): void {
    const run = this.must(id);
    run.teams = [];
    for (let i = 0; i * size < run.entrants.length; i++) {
      const members = run.entrants.slice(i * size, (i + 1) * size);
      run.teams.push({
        id: `tm_${String(i + 1)}`,
        name: `Team ${String(i + 1)}`,
        formed_by: "random",
        members: members.map((e) => ({ entrant_id: e.id, pinned: false })),
      });
    }
    run.revision += 1;
  }

  private sides(run: RunView) {
    return run.teams.length > 0
      ? run.teams.map((t) => ({
          side_id: t.id,
          team_id: t.id,
          name: t.name,
          entrant_ids: t.members.map((m) => m.entrant_id),
        }))
      : run.entrants.map((e) => ({
          side_id: e.id,
          team_id: null,
          name: e.name,
          entrant_ids: [e.id],
        }));
  }

  /** Lock and start: one match of every side, or a bracket's round 1 of pairs. */
  async lock(id: string, bracket = false): Promise<void> {
    const run = this.must(id);
    const sides = this.sides(run);
    const groups = bracket
      ? Array.from({ length: Math.ceil(sides.length / 2) }, (_, i) => sides.slice(i * 2, i * 2 + 2))
      : [sides];
    run.matches = groups.map((g, i): RunMatch => ({
      id: `m_${run.id}_${String(i + 1)}`,
      round: 1,
      label: bracket ? `Round 1 · Match ${String(i + 1)}` : run.game.name,
      state: "playing",
      sides: g,
      runner: null,
      steps: [],
      games: [],
      winner: null,
    }));
    run.rounds = [{ number: 1, match_ids: run.matches.map((m) => m.id) }];
    run.state = "locked";
    run.revision += 1;
    await this.emit(id, "matches.run.locked");
    await this.emit(id, "matches.round.opened", { round_number: 1 });
    for (const m of run.matches) await this.emit(id, "matches.match.started", { match: m });
    await this.emit(id, "matches.run.step_taken", { step: "lock_and_start", match_id: null });
  }

  /** A match is scored: its first side wins. */
  async score(id: string, matchId: string): Promise<void> {
    const run = this.must(id);
    const m = run.matches.find((x) => x.id === matchId) as RunMatch;
    m.state = "scored";
    m.winner ??= m.sides[0]?.side_id ?? null;
    run.revision += 1;
    await this.emit(id, "matches.match.scored", { match: structuredClone(m) });
  }

  /** Score ready: the placements in side order, place 1, 2, then 3… (or `places`). */
  async settle(id: string, places?: (number | null)[]): Promise<void> {
    const run = this.must(id);
    const sides = this.sides(run);
    run.placements = sides.map((s, i) => ({
      place: places === undefined ? i + 1 : (places[i] ?? null),
      side_id: s.side_id,
      team_id: s.team_id,
      entrant_ids: s.entrant_ids,
      people: s.entrant_ids.map((e) => {
        const p = run.entrants.find((x) => x.id === e) as Person;
        return { user_id: p.user_id, discord_user_id: p.discord_user_id, name: p.name };
      }),
    }));
    for (const m of run.matches) m.state = "scored";
    run.state = "done";
    run.revision += 1;
    const first = run.matches[0];
    const bracket = run.rounds.some((r) => r.match_ids.length > 1);
    if (!bracket && first !== undefined)
      await this.emit(id, "matches.match.scored", { match: structuredClone(first) });
    await this.emit(id, "matches.run.settled");
    await this.emit(id, "matches.run.step_taken", { step: "score_ready", match_id: null });
  }
}

const conflict = (code: string) => new KitError(code, { status: 409, code });
