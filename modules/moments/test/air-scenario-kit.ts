/**
 * A scenario driver for the airtime pass (air.ts, #1368): a fake clock in seconds from T0, Screen's
 * reports, and what each zone holds as Screen would from the override events Moments sent. Moments
 * get short names, so a zone's state reads as `hot1.main.2` rather than an id.
 */
import type { MomentRequest } from "../src/engine.js";
import type { EndReason } from "../src/engine.js";
import { DEFAULT_ORDERS } from "../src/arbiter.js";
import { applyClaims } from "../src/placements.js";
import { tickTenant } from "../src/tick.js";
import { lockMoment } from "../src/store.js";
import type { MomentRow } from "../src/store.js";
import { claims } from "./helpers.js";
import type { World } from "./helpers.js";

/** One override as a zone holds it; times in seconds from T0, step lengths in seconds. */
export interface Shown {
  id: string;
  regions: string[];
  from: number;
  until: number | null;
  steps: number[] | null;
}

export const card: MomentRequest = {
  class: "finals",
  template: "winner_card",
  content: { title: "Demo Cup: champion", names: ["Demo Team"], points: 3, image_url: null },
  origin: "rule",
  rule_id: "finals_result",
  why: "rule: tournament.match.finished",
  regions: ["hero"],
  ttl_seconds: 60,
  dedupe_key: "finals_result:m_1",
};

export const hot = (n: number, ttl: number | null = null): MomentRequest => ({
  class: "hot_game",
  template: "hot_game",
  content: { game: { id: `g_${String(n)}`, name: `Game ${String(n)}` }, players: 10 + n },
  origin: "rule",
  rule_id: "hot_game",
  why: "rule: games.surge.started",
  regions: ["hero", "rail"],
  ttl_seconds: ttl,
  dedupe_key: `hot_game:g_${String(n)}`,
});

/** A crew stream on the full screen: it keeps the zone until it is ended. */
export const stream: MomentRequest = {
  class: "stream",
  kind: "takeover",
  template: "stream",
  content: { title: "Demo stream" },
  origin: "crew",
  rule_id: null,
  why: "crew: stream",
  regions: ["full"],
  zones: ["main"],
  ttl_seconds: null,
};

export function scenario(w: World) {
  const names = new Map<string, string>();
  const ids = new Map<string, string>();
  const secs = (iso: unknown) =>
    typeof iso === "string" ? (Date.parse(iso) - w.at(0).getTime()) / 1000 : null;
  const short = (id: string) => {
    const [m, ...rest] = id.split(".");
    return [names.get(m as string) ?? m, ...rest].join(".");
  };
  const id = (name: string) => {
    const i = ids.get(name);
    if (i === undefined) throw new Error(`no moment ${name}`);
    return i;
  };
  const moment = async (name: string): Promise<MomentRow> => {
    const m = await w.tx("demo", (c) => lockMoment(c, id(name)));
    if (m === null) throw new Error(`no moment ${name}`);
    return m;
  };

  // What Screen held before the events counted from `since` (a deploy's old overrides).
  let base: Record<string, unknown>[] = [];
  let since = 0;
  /** Every override live now, from what Moments sent, as Screen keeps them. */
  const live = () => {
    const held = new Map(base.map((o) => [o.id as string, o]));
    for (const e of w.events("demo").slice(since)) {
      if (e.type === "moments.override.ended") held.delete(e.data.override_id as string);
      else if (e.type.startsWith("moments.override.")) {
        const o = e.data.override as Record<string, unknown>;
        held.set(o.id as string, o);
      }
    }
    return [...held.values()];
  };

  return {
    id,
    moment,
    async zone(key: string) {
      await w.tx("demo", (c) =>
        c.query(`INSERT INTO moments_zones (zone_key) VALUES ($1) ON CONFLICT DO NOTHING`, [key]),
      );
    },
    async airtime(json: string) {
      await w.tx("demo", (c) =>
        c.query(
          `INSERT INTO moments_priorities (event_order, zone_orders, revision, airtime)
           VALUES ($1, '{}', 1, $2) ON CONFLICT (tenant_id) DO UPDATE SET airtime = EXCLUDED.airtime`,
          [DEFAULT_ORDERS.order, json],
        ),
      );
    },
    async request(at: number, name: string, r: MomentRequest) {
      const a = await w.tx("demo", (c) => w.engine.request(c, r, w.at(at)));
      if (a.status === "refused") throw new Error(`${name} refused`);
      names.set(a.moment.id, name);
      ids.set(name, a.moment.id);
      return a.moment;
    },
    async end(at: number, name: string, reason: EndReason = "source_ended") {
      await w.tx("demo", async (c) => {
        const m = await lockMoment(c, id(name));
        if (m !== null) await w.engine.end(c, m, reason, null, w.at(at));
      });
    },
    /**
     * The state #777's deploy finds (plan D19): one override `<id>` per running moment on every
     * zone, ending at `until`, no slots, and Screen showing each one it had placed where it was.
     */
    async deploy(until: number) {
      base = await w.tx("demo", async (c) => {
        const { rows: placed } = await c.query(
          `SELECT moment_id, zone_key, role FROM moment_placements WHERE state = 'placed'`,
        );
        for (const t of [
          "moment_slots",
          "moments_zone_air",
          "moment_placements",
          "moment_overrides",
        ])
          await c.query(`DELETE FROM ${t}`);
        await c.query(
          `UPDATE moments SET expires_at = $1, fresh_at = NULL WHERE ended_at IS NULL`,
          [w.at(until)],
        );
        const { rows } = await c.query(
          `INSERT INTO moment_overrides (override_id, moment_id, sent)
           SELECT id, id, jsonb_build_object('id', id, 'kind', kind, 'zones', '[]'::jsonb,
             'rank', 50, 'template', template, 'content', content, 'regions', to_jsonb(regions),
             'expires_at', $1::text, 'starts_at', starts_at, 'steps', steps)
           FROM moments WHERE ended_at IS NULL RETURNING sent`,
          [w.at(until).toISOString()],
        );
        for (const p of placed)
          await c.query(
            `INSERT INTO moment_placements (override_id, zone_key, moment_id, state, role, since, placed_once)
             VALUES ($1, $2, $1, 'placed', $3, $4, true)`,
            [p.moment_id, p.zone_key, p.role, w.at(0)],
          );
        return rows.map((r) => r.sent as Record<string, unknown>);
      });
      since = w.events("demo").length;
    },
    tick: (at: number) => w.tx("demo", (c) => tickTenant(c, w.engine, w.at(at))),
    /** Screen's report for `zone`: overrides by short name (`card.main`); placed in their first region. */
    async report(
      at: number,
      zone: string,
      r: { placed?: string[]; hidden?: string[]; unplaced?: string[] },
    ) {
      const full = (s: string) => {
        const [n, ...rest] = s.split(".");
        return [id(n as string), ...rest].join(".");
      };
      const placed = (r.placed ?? []).map((s): [string, string] => {
        const o = live().find((x) => x.id === full(s));
        return [full(s), ((o?.regions as string[] | undefined) ?? ["hero"])[0] as string];
      });
      await w.tx("demo", (c) =>
        applyClaims(
          c,
          claims(zone, placed, (r.unplaced ?? []).map(full), (r.hidden ?? []).map(full)),
          w.at(at),
          w.engine,
        ),
      );
    },
    /** What `zone` holds now, sorted by id. */
    screen(zone: string): Shown[] {
      return live()
        .filter((o) => {
          const z = o.zones as string[];
          return z.length === 0 || z.includes(zone);
        })
        .map((o) => ({
          id: short(o.id as string),
          regions: o.regions as string[],
          from: secs(o.starts_at) as number,
          until: secs(o.expires_at),
          steps:
            (o.steps as { duration_ms: number }[] | null)?.map((s) => s.duration_ms / 1000) ?? null,
        }))
        .sort((a, b) => (a.id < b.id ? -1 : 1));
    },
    /** The override events about one override, by short id, in order. */
    sent(shortId: string): string[] {
      return w
        .events("demo")
        .filter((e) => {
          const o = e.data.override as { id?: string } | undefined;
          const i = o?.id ?? (e.data.override_id as string | undefined);
          return i !== undefined && short(i) === shortId;
        })
        .map((e) => e.type.replace("moments.override.", ""));
    },
    async ended(name: string) {
      return (await moment(name)).end_reason;
    },
  };
}
