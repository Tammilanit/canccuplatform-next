/**
 * Where a claim stands in the ticker's place now (#899; contracts/screen.md, Ticker), so the bot's
 * `/ticker` and Studio say when a person's line shows instead of "on every screen". Read from each
 * zone's stored landscape view, the one `screen.claims.changed` reports: what its screens draw.
 */
import type { SqlClient } from "@lanstage/kit";
import type { Claim } from "../compose/claims.js";
import { endOf, overrideOf } from "../compose/claims.js";
import type { Override } from "../compose/claims.js";
import type { ZoneRecordView, ZoneStore } from "../push/store.js";

/** One zone whose ticker a claim covers or stands in for. */
export interface TickerHold {
  zone_key: string;
  zone_name: string;
  /** The claim's template: `announcement`, `ticker` for an announcement's line, or another. */
  template: string;
  /** The announcement's `level`; null for a claim that is no announcement or names none. */
  level: string | null;
  until: string | null;
}

export interface TickerHeld {
  held: TickerHold[];
  /** The event's zones, so "on every screen" is told from "on some". */
  zone_count: number;
}

const shown = (claim: Claim | null | undefined, nowMs: number): claim is Claim => {
  if (claim == null || claim.hidden) return false;
  const end = endOf(claim);
  return end === null || nowMs < end;
};

/**
 * The claim in the ticker's place: a full screen that does not keep the ticker running (an urgent
 * card draws its instruction band there), else the claim in the `ticker` role.
 */
export function holderOf(view: ZoneRecordView | undefined, nowMs: number): Claim | null {
  const regions = view?.regions ?? [];
  const full = regions.find((r) => r.role === "full")?.claim;
  if (shown(full, nowMs) && full.keep_ticker !== true) return full;
  const ticker = regions.find((r) => r.role === "ticker")?.claim;
  return shown(ticker, nowMs) ? ticker : null;
}

/** An announcement's level; for its ticker line, its card's (they share the source). */
export function levelOf(claim: Claim, overrides: readonly Override[]): string | null {
  const level = (c: Record<string, unknown>) => (typeof c.level === "string" ? c.level : null);
  if (claim.template === "announcement") return level(claim.content);
  if (claim.template !== "ticker") return null;
  const line = overrides.find((o) => o.id === claim.override_id);
  const card = overrides.find(
    (o) =>
      o.template === "announcement" &&
      line !== undefined &&
      line.source_ref !== null &&
      o.source_module === line.source_module &&
      o.source_ref === line.source_ref,
  );
  if (card !== undefined) return level(card.content);
  return claim.content.urgent === true ? "urgent" : null;
}

export async function tickerHeld(
  c: SqlClient,
  zones: Pick<ZoneStore, "read">,
  nowMs: number,
): Promise<TickerHeld> {
  const { rows } = await c.query("SELECT key, name FROM screen_zones ORDER BY key");
  const holders = await Promise.all(
    (rows as { key: string; name: string }[]).map(async (z) => {
      const record = await zones.read(z.key);
      return { zone: z, claim: holderOf(record?.views.landscape, nowMs) };
    }),
  );
  const held = holders.filter((x): x is { zone: (typeof x)["zone"]; claim: Claim } => !!x.claim);
  if (held.length === 0) return { held: [], zone_count: rows.length };
  const { rows: stored } = await c.query(
    "SELECT override FROM screen_claims WHERE NOT ended AND override IS NOT NULL",
  );
  const overrides = stored.flatMap((r) => overrideOf(r.override) ?? []);
  return {
    held: held.map(({ zone, claim }) => {
      const end = endOf(claim);
      return {
        zone_key: zone.key,
        zone_name: zone.name,
        template: claim.template,
        level: levelOf(claim, overrides),
        until: end === null ? null : new Date(end).toISOString(),
      };
    }),
    zone_count: rows.length,
  };
}
