/**
 * The wiki check (contracts/games.md, The wiki check, LAN wikis). Once a day, and when the
 * pattern changes, each generated link of the event's listed games gets a plain GET: no
 * credentials, through the outbound address guard (kit-ts `checkOutbound`, the TypeScript side of
 * tenants' guard), one page per `WIKI_GAP_MS` per event, no redirect followed, the status code
 * only. A clear 404 or 410 makes the game fall back to the main page; anything else that is not
 * a page (a 500, a timeout, a refused connection) is unknown and keeps the last result.
 *
 * A private address is fetched only when a superadmin approved that exact hostname for the event
 * (the tenant context's `wiki_lan_hostname`), with a shorter timeout.
 */
import { checkOutbound, withTenant } from "@lanstage/kit";
import type { Resolve } from "@lanstage/kit";
import { gamesOn } from "./http.js";
import type { AppDeps } from "./http.js";
import { bump } from "./store.js";
import { wikiLink } from "./wiki.js";

/** The per-event rate limit: one page a second. */
export const WIKI_GAP_MS = 1000;
const DAY_MS = 24 * 3600_000;
/** The most pages one run asks; the rest, checked longest ago first, wait for the next day. */
const MAX_PAGES = 500;
const TIMEOUT_MS = 5000;
const LAN_TIMEOUT_MS = 2000;

type Deps = Pick<AppDeps, "db" | "tenants" | "outbound" | "now" | "log">;

/** The check of the current event, when it is due; the number of pages asked. */
export async function runWikiCheck(
  deps: Deps,
  tenant: string,
  maxPages = MAX_PAGES,
): Promise<number> {
  const ctx = await deps.tenants.byId(tenant);
  if (ctx === null || ctx.status === "archived" || !gamesOn(ctx)) return 0;
  const now = deps.now();
  // Claimed in one statement, so two containers never check one event at once.
  const claim = await deps.db.tenant((c) =>
    c.query(
      `UPDATE games_event SET wiki_checked_at = $1, wiki_checked_revision = wiki_revision
       WHERE wiki_pattern IS NOT NULL AND (wiki_checked_at IS NULL OR wiki_checked_at <= $2
         OR wiki_checked_revision IS DISTINCT FROM wiki_revision)
       RETURNING wiki_pattern`,
      [now, new Date(now.getTime() - DAY_MS)],
    ),
  );
  const pattern = (claim.rows[0] as { wiki_pattern: string } | undefined)?.wiki_pattern;
  if (pattern === undefined) return 0;
  const { rows } = await deps.db.tenant((c) =>
    c.query(
      `SELECT id, coalesce(own_name, name) AS name FROM games_entries
       WHERE status = 'active' AND wiki_url IS NULL AND NOT wiki_none
       ORDER BY wiki_asked_at NULLS FIRST, id LIMIT $1`,
      [maxPages],
    ),
  );
  const looked = new Map<string, Promise<string[]>>();
  const resolve: Resolve = (host) => {
    let got = looked.get(host);
    if (got === undefined) looked.set(host, (got = deps.outbound.resolve(host)));
    return got;
  };
  const refusedHosts = [...deps.outbound.refusedHosts, ctx.primary_hostname ?? ""];
  let asked = 0;
  let lan: boolean | null = null;
  let changed = false;
  for (const g of rows as { id: string; name: string }[]) {
    // Taken, whatever comes of it (a bad link, a refused address), so the next run moves on.
    await deps.db.tenant((c) =>
      c.query(`UPDATE games_entries SET wiki_asked_at = $2 WHERE id = $1`, [g.id, now]),
    );
    // wikiView compares the raw link: URL's href may re-encode it (' → %27, an upper-case host).
    const link = wikiLink(pattern, g.name);
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      continue;
    }
    const target = await checkOutbound(url, {
      resolve,
      refusedHosts,
      approvedLanHost: ctx.wiki_lan_hostname ?? null,
    });
    if (!target.ok) {
      if (target.reason === "lan") lan = true;
      continue;
    }
    lan = target.lan;
    if (asked > 0) await deps.outbound.sleep(WIKI_GAP_MS);
    asked += 1;
    const status = await deps.outbound.status(url, target.address, {
      timeoutMs: target.lan ? LAN_TIMEOUT_MS : TIMEOUT_MS,
    });
    const found =
      status === 404 || status === 410
        ? false
        : status !== null && status >= 200 && status < 400
          ? true
          : null;
    if (found === null) continue;
    const r = await deps.db.tenant((c) =>
      c.query(
        `UPDATE games_entries SET wiki_found = $2, wiki_checked_url = $3
         WHERE id = $1 AND (wiki_found IS DISTINCT FROM $2 OR wiki_checked_url IS DISTINCT FROM $3)
         RETURNING id`,
        [g.id, found, link],
      ),
    );
    changed ||= r.rows.length > 0;
  }
  const lanNow = lan;
  await deps.db.tenant(async (c) => {
    if (lanNow !== null) {
      const r = await c.query(
        `UPDATE games_event SET wiki_lan = $1 WHERE wiki_lan IS DISTINCT FROM $1 RETURNING 1`,
        [lanNow],
      );
      changed ||= r.rows.length > 0;
    }
    // The links in the catalogue changed: its cached copies go with the version.
    if (changed) await bump(c);
  });
  return asked;
}

/** Every event games serves whose check is due, one after another. */
export async function runWikiChecks(deps: Deps): Promise<void> {
  const { rows } = await deps.db.global((c) =>
    c.query(`SELECT tenant_id FROM games_tenants ORDER BY tenant_id`, []),
  );
  for (const { tenant_id } of rows as { tenant_id: string }[]) {
    await withTenant(tenant_id, () => runWikiCheck(deps, tenant_id)).catch((err: unknown) => {
      deps.log.warn({ err, tenant: tenant_id }, "the wiki check failed");
    });
  }
}
