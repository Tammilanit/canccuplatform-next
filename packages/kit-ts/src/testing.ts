/**
 * Test helpers for modules that use the kit: an in-memory StreamStore, leak tests and the
 * test-database guard.
 */
import type { Event, Handler } from "./bus.js";
import { newId } from "./context.js";
import type { SqlClient } from "./db.js";
import type { StreamEntries, StreamEntry, StreamStore } from "./store.js";
import { withTenant } from "./tenant.js";

export { MemoryEventFiles } from "./testing-event-files.js";

export interface XAddCall {
  stream: string;
  fields: Record<string, string>;
  maxlen: number;
  approximate: boolean;
}

/** Keeps streams in memory and records every xadd call (trimming is recorded, not applied). */
export class MemoryStreamStore implements StreamStore {
  readonly streams = new Map<string, StreamEntry[]>();
  readonly calls: XAddCall[] = [];
  healthy = true;
  private seq = 0;
  private waiters: (() => void)[] = [];

  appendRaw(stream: string, fields: Record<string, string>): string {
    this.seq += 1;
    const id = `${this.seq}-0`;
    const list = this.streams.get(stream) ?? [];
    list.push([id, { ...fields }]);
    this.streams.set(stream, list);
    const waiters = this.waiters;
    this.waiters = [];
    for (const wake of waiters) wake();
    return id;
  }

  xadd(
    stream: string,
    fields: Record<string, string>,
    options: { maxlen: number; approximate: boolean },
  ): Promise<string> {
    this.calls.push({ stream, fields: { ...fields }, ...options });
    return Promise.resolve(this.appendRaw(stream, fields));
  }

  private lastId(stream: string): string {
    const list = this.streams.get(stream);
    return list?.[list.length - 1]?.[0] ?? "0-0";
  }

  async xread(
    streams: Record<string, string>,
    options: { blockMs: number; count: number },
  ): Promise<StreamEntries> {
    const start = Object.entries(streams).map(([s, id]): [string, number] => [
      s,
      Number((id === "$" ? this.lastId(s) : id).split("-")[0]),
    ]);
    const collect = (): StreamEntries =>
      start.flatMap(([stream, after]): StreamEntries => {
        const found = (this.streams.get(stream) ?? []).filter(
          ([id]) => Number(id.split("-")[0]) > after,
        );
        return found.length > 0 ? [[stream, found.slice(0, options.count)]] : [];
      });
    const found = collect();
    if (found.length > 0 || options.blockMs <= 0) return found;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, options.blockMs);
      this.waiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    return collect();
  }

  lastEntryId(stream: string): Promise<string> {
    return Promise.resolve(this.lastId(stream));
  }

  scan(pattern: string): Promise<string[]> {
    const re = new RegExp(
      `^${pattern
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replaceAll("*", ".*")
        .replaceAll("?", ".")}$`,
    );
    return Promise.resolve([...this.streams.keys()].filter((s) => re.test(s)));
  }

  ping(): Promise<void> {
    return this.healthy ? Promise.resolve() : Promise.reject(new Error("valkey unreachable"));
  }

  close(): Promise<void> {
    return Promise.resolve();
  }
}

/** A valid tenant event envelope, as another module would publish it. */
export function tenantEvent(
  tenant: string,
  type: string,
  data: Record<string, unknown> = {},
): Event {
  return {
    id: newId(),
    type,
    version: 1,
    time: new Date().toISOString(),
    source: type.split(".")[0] ?? "",
    tenant,
    data,
  };
}

/** One tenant's data reached another (0013 item 8). */
export class TenantLeak extends Error {
  override name = "TenantLeak";
}

export interface IsolationProbe {
  /** Store data containing `marker` for `tenant`, the way a user or another module would. */
  seed(tenant: string, marker: string): Promise<void>;
  /** Read as `tenant`, the way a user or consumer would: a response body, rows, a file list. */
  read(tenant: string): Promise<unknown>;
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  return value === undefined ? "" : JSON.stringify(value);
}

/**
 * The cross-tenant leak test for one endpoint or consumer: each tenant must read back its own
 * marker and never the other's. Seed and read run inside withTenant; an HTTP probe also sends the
 * tenant's hostname. A read that does not even return its own marker fails too, so a probe that
 * reads the wrong thing cannot pass.
 */
export async function assertTenantIsolation(
  probe: IsolationProbe,
  tenants: [string, string] = ["leak-a", "leak-b"],
): Promise<void> {
  const markers = new Map(tenants.map((t) => [t, `leak-marker-${t}-${newId()}`]));
  for (const [tenant, marker] of markers)
    await withTenant(tenant, () => probe.seed(tenant, marker));
  for (const tenant of tenants) {
    const text = asText(await withTenant(tenant, () => probe.read(tenant)));
    if (!text.includes(markers.get(tenant) ?? "")) {
      throw new Error(`${tenant} did not read back its own data, so the leak test proves nothing`);
    }
    for (const [other, marker] of markers) {
      if (other !== tenant && text.includes(marker)) {
        throw new TenantLeak(`${tenant} can read data of ${other}`);
      }
    }
  }
}

/** Run a consumer's handler the way the bus does: inside the event's tenant. */
export async function deliverAs(handler: Handler, event: Event): Promise<void> {
  if (event.tenant === undefined) throw new RangeError("a tenant event needs a tenant");
  await withTenant(event.tenant, () => handler(event));
}

export interface StoredValue {
  table: string;
  column: string;
  /** The searched value this column holds, as given. */
  value: string;
  rows: number;
}

/**
 * The privacy sweep: every column of the module's tables (those whose name starts with
 * `tablePrefix`) that still holds one of `values`, say a deleted person's user id, Discord id and
 * name. The columns come from information_schema, never a hand list, so a column added later is
 * searched without anyone editing the test: every text, varchar, char, json and jsonb column and
 * arrays of them, matched case-insensitively (a sheet's walk-in key holds a name lowercased).
 * `client` must see every row: a superuser or a role with BYPASSRLS, or RLS would hide the rows
 * of every tenant but its own and the sweep would prove nothing.
 */
export async function findStoredValues(
  client: SqlClient,
  o: { tablePrefix: string; values: string[]; schema?: string },
): Promise<StoredValue[]> {
  if (o.values.some((v) => v === "")) throw new RangeError("an empty value is in every column");
  const role = await client.query(
    `SELECT rolsuper OR rolbypassrls AS sees FROM pg_roles WHERE rolname = current_user`,
  );
  if (role.rows[0]?.sees !== true) {
    throw new Error("the sweep needs a role that sees every row (superuser or BYPASSRLS)");
  }
  const schema = o.schema ?? "public";
  const { rows } = await client.query(
    `SELECT c.table_name, c.column_name, c.data_type, c.udt_name
     FROM information_schema.columns c
     JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
     WHERE c.table_schema = $1 AND left(c.table_name, length($2)) = $2 AND t.table_type = 'BASE TABLE'
     ORDER BY c.table_name, c.column_name`,
    [schema, o.tablePrefix],
  );
  if (rows.length === 0) throw new Error(`no table in ${schema} starts with ${o.tablePrefix}`);
  const TEXT = ["text", "character varying", "character", "json", "jsonb"];
  const ARRAYS = ["_text", "_varchar", "_bpchar", "_json", "_jsonb"];
  const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
  const hits: StoredValue[] = [];
  for (const r of rows as {
    table_name: string;
    column_name: string;
    data_type: string;
    udt_name: string;
  }[]) {
    const searched =
      TEXT.includes(r.data_type) || (r.data_type === "ARRAY" && ARRAYS.includes(r.udt_name));
    if (!searched) continue;
    for (const value of o.values) {
      const found = await client.query(
        `SELECT count(*)::int AS n FROM ${quote(schema)}.${quote(r.table_name)}
         WHERE strpos(lower(${quote(r.column_name)}::text), lower($1)) > 0`,
        [value],
      );
      const n = Number(found.rows[0]?.n ?? 0);
      if (n > 0) hits.push({ table: r.table_name, column: r.column_name, value, rows: n });
    }
  }
  return hits;
}

/**
 * Rejects unless `client` is connected to a database whose name ends in `_test`. Module tests drop
 * and empty their tables, and a test database may share its server with a local stack's `lanstage`
 * one, so only the name tells them apart (docs/ci.md, modules). The server answers, not the URL,
 * so `PGDATABASE` and URL parameters cannot slip past. Call it before the first DROP or TRUNCATE.
 */
export async function requireTestDatabase(client: SqlClient): Promise<void> {
  const { rows } = await client.query("SELECT current_database() AS name");
  const found = rows[0]?.name;
  const name = typeof found === "string" ? found : "";
  if (!name.endsWith("_test")) {
    throw new Error(
      `the tests are connected to the database "${name}": they drop and empty tables, so they ` +
        "run only on a database whose name ends in _test (docs/ci.md#modules)",
    );
  }
}
