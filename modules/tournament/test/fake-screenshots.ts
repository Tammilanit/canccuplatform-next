/**
 * The fake matches' score screenshots (contracts/matches.md, Screenshots), as the real module
 * answers them: the side is `as` (else the caller's crew right), a decide takes only a draft and
 * answers 404 otherwise, and a write's key replays its first answer, as matches' idempotency does.
 */
import type { AsPerson, CrewAnswer } from "../src/matches-client.js";
import type { RunView } from "../src/types.js";

export interface Shot {
  run: string;
  match: string;
  id: string;
  file: string;
  source: string;
  state: string;
}

/** The fake's crew: their cookie's session id has the crew right in matches. */
const CREW = ["lead", "mika", "sanna"];

const refusal = (status: number, code: string, message: string): CrewAnswer => ({
  status,
  body: { error: { code, message } },
});

export class FakeScreenshots {
  /** Screenshots sent with `POST …/screenshots`, and their decisions. */
  readonly list: Shot[] = [];
  /** The next decide is taken, its answer lost on the way back (502). */
  decideLost = false;
  /** Decides are refused by a rule of the match (409 `match_scored`); the draft stays a draft. */
  decideRefused = false;
  /**
   * The next call of one step goes wrong once: refused by a rule of the match (409, nothing done),
   * matches unreachable (503, nothing done), or taken with its answer lost on the way back (502).
   */
  fault: { step: "register" | "decide"; outcome: "refused" | "unreachable" | "lost" } | null = null;
  private readonly keys = new Map<string, CrewAnswer>();
  private n = 0;

  /** `GET <run>/matches/<match>/screenshots`: the match's, as matches lists them. */
  listed(path: string): CrewAnswer {
    const [runId = "", , matchId = ""] = path.split("/");
    const screenshots = this.list
      .filter((x) => x.run === runId && x.match === matchId)
      .map((x) => ({ id: x.id, file: x.file, source: x.source, state: x.state }));
    return { status: 200, body: { screenshots } };
  }

  /** `POST <run>/matches/<match>/screenshots[?as=…]` or `…/screenshots/<id>/decide`. */
  answer(
    runs: Map<string, RunView>,
    who: AsPerson,
    path: string,
    body: Record<string, unknown> | undefined,
    key: string | undefined,
  ): CrewAnswer {
    const step = path.split("?")[0]?.split("/")[4] === undefined ? "register" : "decide";
    const fault = this.fault?.step === step ? this.fault.outcome : null;
    if (fault !== null) this.fault = null;
    if (fault === "unreachable") return refusal(503, "matches_unavailable", "Down.");
    if (fault === "refused") return refusal(409, "match_scored", "The match is scored.");
    const taken = this.take(runs, who, path, body, key);
    return fault === "lost" ? refusal(502, "matches_unavailable", "Lost.") : taken;
  }

  private take(
    runs: Map<string, RunView>,
    who: AsPerson,
    path: string,
    body: Record<string, unknown> | undefined,
    key: string | undefined,
  ): CrewAnswer {
    const again = key === undefined ? undefined : this.keys.get(key);
    if (again !== undefined) return again;
    const keep = (a: CrewAnswer) => {
      if (key !== undefined) this.keys.set(key, a);
      return a;
    };
    const [bare = "", query = ""] = path.split("?");
    const [runId = "", , matchId = "", , shotId] = bare.split("/");
    const run = runs.get(runId);
    const m = run?.matches.find((x) => x.id === matchId);
    if (run === undefined || m === undefined) return refusal(404, "not_found", "No such match.");
    if (shotId !== undefined) {
      if (this.decideRefused) return refusal(409, "match_scored", "The match is scored.");
      const shot = this.list.find((x) => x.id === shotId && x.state === "draft");
      if (shot === undefined) return refusal(404, "not_found", "No such screenshot draft.");
      shot.state = String(body?.decision);
      keep({ status: 200, body: { run: structuredClone(run) } });
      if (!this.decideLost) return { status: 200, body: { run: structuredClone(run) } };
      this.decideLost = false;
      return refusal(502, "matches_unavailable", "Lost.");
    }
    const caller = /lanstage_session=([a-z0-9]+)/.exec(who.cookie)?.[1] ?? "";
    const players = m.sides
      .flatMap((s) => s.entrant_ids)
      .map((e) => run.entrants.find((x) => x.id === e)?.user_id);
    const asPlayer = new URLSearchParams(query).get("as") === "player";
    const isCrew = !asPlayer && CREW.includes(caller);
    if (!isCrew && !players.includes(`u_${caller}`))
      return refusal(409, "not_a_player", "Only players.");
    const shot = {
      run: runId,
      match: m.id,
      id: `ss_${String(++this.n)}`,
      file: String(body?.file),
      source: isCrew ? "crew" : "player",
      state: "draft",
    };
    this.list.push(shot);
    return keep({ status: 201, body: { screenshot_id: shot.id } });
  }
}
