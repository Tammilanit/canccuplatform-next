/**
 * The 24-hour preview (contracts/games.md, The preview; O2): the event's kept minute counts
 * replayed through the surge rule with the settings the organiser is trying, before they save.
 */
import { AdminUnavailable } from "@lanstage/kit";
import type { FastifyInstance } from "fastify";
import { invalid } from "./errors.js";
import { MODERATE, checkOn, crew } from "./http.js";
import type { AppDeps } from "./http.js";
import { RISE_WINDOW_MS, replay } from "./surge-rule.js";
import type { SurgeRule } from "./surge-rule.js";
import { RISES, minuteOf, namesOf, riseName, unignoredSince } from "./surges.js";

const DAY_MS = 24 * 3600_000;
type Q = Record<string, string | undefined>;

function intOf(raw: string | undefined, field: string, min: number, max: number): number | null {
  if (raw === undefined) return null;
  const n = Number(raw);
  if (raw === "" || !Number.isInteger(n) || n < min || n > max)
    throw invalid(field, `must be ${min}–${max}`);
  return n;
}

/** The settings tried: each given one, the event's own for the rest (surges count as on). */
async function tried(deps: AppDeps, tenant: string, q: Q): Promise<SurgeRule> {
  const threshold = intOf(q.threshold, "threshold", 2, 500);
  const cooldown = intOf(q.cooldown_minutes, "cooldown_minutes", 1, 1440);
  // Own keys only: `constructor` and the like are on every object, and no value.
  if (q.rise !== undefined && !Object.hasOwn(RISES, q.rise))
    throw invalid("rise", "must be off, 2 or 4");
  const own =
    threshold === null || cooldown === null || q.rise === undefined
      ? await deps.surgeRule(tenant).catch((err: unknown) => {
          throw new AdminUnavailable(`the event's surge settings are unread: ${String(err)}`);
        })
      : null;
  return {
    on: true,
    threshold: threshold ?? (own as SurgeRule).threshold,
    rise: q.rise === undefined ? (own as SurgeRule).rise : (RISES[q.rise] as number),
    cooldownMinutes: cooldown ?? (own as SurgeRule).cooldownMinutes,
  };
}

export function previewRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get("/api/games/surges/preview", async (request) => {
    const ctx = checkOn(request);
    await crew(deps, request, MODERATE);
    const rule = await tried(deps, ctx.tenant_id, request.query as Q);
    const to = deps.now();
    const from = new Date(to.getTime() - DAY_MS);
    return deps.db.tenant(async (c) => {
      // The ten minutes before `from` are the first minutes' ground to rise from.
      const { rows } = await c.query(
        `SELECT counted_at, counts FROM games_minutes
         WHERE counted_at >= $1 AND counted_at <= $2 ORDER BY counted_at`,
        [new Date(from.getTime() - RISE_WINDOW_MS), to],
      );
      const minutes = (rows as { counted_at: Date; counts: Record<string, number> }[]).map(minuteOf); // prettier-ignore
      const ids = [...new Set(minutes.flatMap((m) => [...m.counts.keys()]))];
      const since = await unignoredSince(c, ids, new Date(from.getTime() - RISE_WINDOW_MS));
      const found = replay(rule, minutes, since).filter((s) => s.started_at >= from.getTime());
      // A game ignored since never surges: the preview leaves it out as the rule would.
      const { rows: active } = await c.query(
        `SELECT id FROM games_entries WHERE status = 'active' AND id = ANY($1)`,
        [[...new Set(found.map((s) => s.game_id))]],
      );
      const live = new Set((active as { id: string }[]).map((r) => r.id));
      const surges = found.filter((s) => live.has(s.game_id));
      const names = await namesOf(c, [...live]);
      const game = (id: string) => ({ id, name: names.get(id) ?? "" });
      const per = new Map<string, number>();
      for (const s of surges) per.set(s.game_id, (per.get(s.game_id) ?? 0) + 1);
      return {
        from: from.toISOString(),
        to: to.toISOString(),
        threshold: rule.threshold,
        rise: riseName(rule.rise),
        cooldown_minutes: rule.cooldownMinutes,
        games: [...per]
          .map(([id, n]) => ({ game: game(id), surges: n }))
          .sort((a, b) => b.surges - a.surges || a.game.name.localeCompare(b.game.name)),
        surges: surges.map((s) => ({
          game: game(s.game_id),
          started_at: new Date(s.started_at).toISOString(),
          ended_at: s.ended_at === null ? null : new Date(s.ended_at).toISOString(),
          players: s.players,
        })),
      };
    });
  });
}
