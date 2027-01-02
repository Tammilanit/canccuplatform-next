/**
 * The Finals news cards' test world (#1723): the bot's `bot.finals.*` events as contracts/bot.md
 * gives them, the bot's read as Moments reads it, the run of show, and a screen that places every
 * override it is sent, so on-air clocks run as on a real zone.
 */
import type pg from "pg";
import type { Event } from "@lanstage/kit";
import { handleTenantEvent } from "../src/consumer.js";
import { finalsTick } from "../src/rules-finals.js";
import type { FinalsNow } from "../src/rules-finals.js";
import { applyClaims } from "../src/placements.js";
import { tickTenant } from "../src/tick.js";
import { claims, freshDatabase, world } from "./helpers.js";
import type { World } from "./helpers.js";
import { event } from "./fixtures.js";

export const SEASON = { id: "4", name: "Frost Open", format: "eight", mode: "individual" };
const TEAMS = ["1", "2", "3", "4", "5", "6", "7", "8"].map((id) => ({
  id,
  name: `Team ${id}`,
  players: [`P${id}a`, `P${id}b`, `P${id}c`],
}));

export const news = {
  opened: (at: string, season = SEASON) =>
    event("bot.finals.signup_opened", { season, capacity: 24, signed_up: 3 }, at),
  drawn: (at: string, season = SEASON) => event("bot.finals.teams_drawn", { season, teams: TEAMS }, at), // prettier-ignore
  decided: (at: string, match: string, round = 1, result = ["1"], season = SEASON) =>
    event(
      "bot.finals.match_decided",
      {
        season,
        round: { round, name: `Round ${String(round)}`, format: "qc" },
        match: { id: match, slot: 1, game: 1, teams: ["1", "2", "3", "4"], result },
      },
      at,
    ),
  undone: (at: string, match: string, round = 1) =>
    event(
      "bot.finals.result_undone",
      { season: SEASON, round: { round, name: `Round ${String(round)}` }, match: { id: match, slot: 1, game: 1, teams: ["1", "2"] } }, // prettier-ignore
      at,
    ),
  cancelled: (at: string) => event("bot.finals.cancelled", { season: SEASON }, at),
  // #1724: the champions as contracts/bot.md gives them.
  champions: (at: string, season = SEASON) =>
    event(
      "bot.finals.champions",
      { season, champions: { id: "7", name: "Team 7", players: ["Routa", "Karhu", "Majava"] }, places: [{ team_id: "7", place: 1 }] }, // prettier-ignore
      at,
    ),
  other: (type: string, at: string) => event(type, { season: SEASON, teams: [] }, at),
};

/** The bot's read as the Finals tab leaves it: 3 minutes, 3 minutes, 90 seconds, 3 minutes. */
export const READ: FinalsNow = {
  season: { id: "4", state: "active" },
  screens: { signup_minutes: 3, teams_minutes: 3, result_seconds: 90, champions_minutes: 3 },
};

/** The bot's read once the season has its champions (#1724). */
export const FINISHED: FinalsNow = { ...READ, season: { id: "4", state: "finished" } };

/** The bot's read while the season is in sign-up (before its teams are drawn). */
export const REGISTER: FinalsNow = { ...READ, season: { id: "4", state: "register" } };

export interface FinalsWorld {
  w: World;
  /** The event's flag `moments.enabled`. */
  on: boolean;
  /** The bot's read: null while Finals is off; undefined while the bot does not answer. */
  read: FinalsNow | null | undefined;
  /** Screen reports every Finals card unplaced (it cannot fill one without the bot's read). */
  unplace: boolean;
  /** Screen reports the champions hidden: a higher full screen (the tournament's own champion). */
  hide: boolean;
  at(iso: string): void;
  deliver(e: Event): Promise<void>;
  /** The clock moves on by `seconds`, the tick and Screen's placements every 10 s. */
  later(seconds: number): Promise<void>;
  /** A run-of-show item of `kind` from `from` to `to` (ISO; null: no end). */
  item(kind: string, from: string, to: string | null): Promise<void>;
  overrides(): Record<string, unknown>[];
  running(): Promise<{ id: string; rule_id: string | null; content: Record<string, unknown>; end_reason: string | null; expires_at: Date | null }[]>; // prettier-ignore
  /** Who held the hero when, in seconds of each Finals card on the screen. */
  onAir: Map<string, number>;
  /** Each 10 s (or minute) step with a Finals card on the screen: its time and the card's id. */
  airLog: { at: number; id: string }[];
  /** On to `iso`: a jump while no card runs or waits, else the clock step by step. */
  until(iso: string): Promise<void>;
  pool: pg.Pool;
}

export async function finalsWorld(start: string): Promise<FinalsWorld> {
  const pool = await freshDatabase();
  const w = world(pool);
  w.now = new Date(start);
  await w.tx("demo", (c) => c.query(`INSERT INTO moments_zones (zone_key) VALUES ('main')`));
  const items: Record<string, unknown>[] = [];
  const onAir = new Map<string, number>();
  const airLog: { at: number; id: string }[] = [];
  const live = () => {
    const held = new Map<string, Record<string, unknown>>();
    for (const e of w.events("demo")) {
      if (e.type === "moments.override.ended") held.delete(e.data.override_id as string);
      else if (e.type.startsWith("moments.override.")) {
        const o = e.data.override as Record<string, unknown>;
        held.set(o.id as string, o);
      }
    }
    return [...held.values()];
  };
  const finals = (o: Record<string, unknown>) => String(o.template).startsWith("finals_");
  const hidden = (o: Record<string, unknown>) => fw.hide && o.template === "finals_champion";
  // Screen places what it is sent in its first region, as a Pulse zone with a hero does.
  const place = () => {
    const all = live();
    const out = all.filter((o) => fw.unplace && finals(o)).map((o) => o.id as string);
    const aside = all.filter(hidden).map((o) => o.id as string);
    const placed = all.filter((o) => !out.includes(o.id as string) && !aside.includes(o.id as string)); // prettier-ignore
    return w.tx(
      "demo",
      (c) =>
      applyClaims(c, claims("main", placed.map((o) => [o.id as string, ((o.regions as string[])[0] ?? "hero")]), out, aside), w.now, w.engine), // prettier-ignore
    );
  };
  const fw: FinalsWorld = {
    w,
    on: true,
    read: READ,
    unplace: false,
    hide: false,
    pool,
    onAir,
    airLog,
    async until(iso) {
      const to = Date.parse(iso);
      while (w.now.getTime() < to) {
        const busy = await w.tx("demo", async (c) => {
          const { rows } = await c.query(
            `SELECT (EXISTS (SELECT 1 FROM moments WHERE ended_at IS NULL)
              OR EXISTS (SELECT 1 FROM moments_sources WHERE kind = 'finals_pending')) AS busy`,
          );
          return rows[0]?.busy === true;
        });
        if (!busy) {
          w.now = new Date(Math.max(w.now.getTime(), to - 60_000));
          await fw.later(60);
          return;
        }
        await fw.later(60);
      }
    },
    at(iso) {
      w.now = new Date(iso);
    },
    async deliver(e) {
      await w.tx("demo", async () => {
        await handleTenantEvent(
          { db: w.db, engine: w.engine, flush: () => w.outbox.flush(), now: () => w.now, finalsNow: () => Promise.resolve(fw.read), momentsOn: () => Promise.resolve(fw.on) }, // prettier-ignore
          e,
        );
      });
      await place();
    },
    async later(seconds) {
      // Long runs step a minute at a time: the clocks are per second, the checks every 10 s.
      const step = seconds > 600 ? 60 : 10;
      for (let t = step; t <= seconds; t += step) {
        w.now = new Date(w.now.getTime() + step * 1000);
        await w.tx("demo", (c) => tickTenant(c, w.engine, w.now, undefined, fw.on));
        await w.tx("demo", (c) => finalsTick(c, w.engine, w.now, fw.read, fw.on));
        await place();
        for (const o of live()) {
          const shown = !fw.unplace && !hidden(o);
          if (
            finals(o) &&
            shown &&
            (o.regions as string[]).some((r) => r === "hero" || r === "full")
          ) {
            // prettier-ignore
            onAir.set(o.id as string, (onAir.get(o.id as string) ?? 0) + step);
            airLog.push({ at: w.now.getTime(), id: o.id as string });
          }
        }
      }
    },
    async item(kind, from, to) {
      items.push({ id: `i_${String(items.length + 1)}`, kind, visibility: "public", status: "scheduled", starts_at: from, ends_at: to, title: kind }); // prettier-ignore
      await w.tx("demo", (c) =>
        c.query(
          `INSERT INTO moments_sources (kind, ref, data, revision) VALUES ('agenda', '', $1, $2)
           ON CONFLICT (tenant_id, kind, ref) DO UPDATE SET data = EXCLUDED.data, revision = EXCLUDED.revision`,
          [JSON.stringify({ items }), items.length],
        ),
      );
    },
    overrides: () =>
      w
        .events("demo")
        .filter((e) => e.type.startsWith("moments.override."))
        .map((e) => ({ type: e.type, reason: e.data.reason, ...(e.data.override as Record<string, unknown>) })), // prettier-ignore
    running: () =>
      w.tx("demo", async (c) => {
        const { rows } = await c.query(
          `SELECT id, rule_id, content, end_reason, expires_at FROM moments WHERE template LIKE 'finals\\_%' ORDER BY starts_at`,
        );
        return rows as Awaited<ReturnType<FinalsWorld["running"]>>;
      }),
  };
  return fw;
}
