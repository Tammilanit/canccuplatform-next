/** The matches app on a real Postgres (RLS needs one), with the bus in memory and fakes for the rest. */
import pg from "pg";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
import {
  AdminClient,
  Bus,
  Outbox,
  RightsChecker,
  ServiceIdentity,
  TenantResolver,
  createHealth,
  createLogger,
  runMigrations,
} from "@lanstage/kit";
import type { Event, TenantContext } from "@lanstage/kit";
import { MemoryStreamStore, requireTestDatabase } from "@lanstage/kit/testing";
import { buildApp } from "../src/app.js";
import { MIGRATIONS_DIR, poolDb } from "../src/db.js";
import { MANAGE, READ } from "../src/http.js";
import type { AppDeps } from "../src/http.js";

/** Tests run only on a database named `*_test` (the harness refuses any other). */
export const DATABASE_URL = process.env.LANSTAGE_DATABASE_URL;

const TABLES = [
  "matches_screenshots",
  "matches_rosters",
  "matches_rooms",
  "matches_requests",
  "matches_steps",
  "matches_games",
  "matches_matches",
  "matches_rounds",
  "matches_keep_apart",
  "matches_team_members",
  "matches_teams",
  "matches_entrants",
  "matches_runs",
  "matches_idempotency",
  "matches_outbox",
  "matches_outbox_tenants",
  "matches_tenants",
  "matches_migrations",
];

export const TRUNCATE = `TRUNCATE ${TABLES.filter((t) => t !== "matches_migrations").join(", ")}`;

export async function freshDatabase(): Promise<pg.Pool> {
  const admin = new pg.Client({ connectionString: DATABASE_URL });
  await admin.connect();
  try {
    await requireTestDatabase(admin);
    await admin.query(`DROP TABLE IF EXISTS ${TABLES.join(", ")} CASCADE`);
    await runMigrations(admin, MIGRATIONS_DIR, { ledger: "matches_migrations", lock: 9 });
  } finally {
    await admin.end();
  }
  return new pg.Pool({ connectionString: DATABASE_URL, max: 20 });
}

const ctx = (id: string, o: Partial<TenantContext> = {}): TenantContext => ({
  tenant_id: id,
  status: "live",
  primary_hostname: `${id}.test`,
  time_zone: "Europe/Helsinki",
  info_page_mode: "public",
  membership: "open",
  admin_access: "internet",
  venue: { id: "v_1", name: "Demo Hall", addresses: ["10.0.0.0/24"] },
  venue_ip_check: { enabled: true, disabled_until: null, reason: null },
  flags_version: 1,
  flags: {},
  ...o,
});

export const TENANTS: Record<string, TenantContext> = {
  "demo.test": ctx("demo"),
  "two.test": ctx("two"),
  "archived.test": ctx("archived", { status: "archived" }),
};

/** Sessions by id: crew members `mika`, `sanna` and `kalle`, `reader` reads only, `p<n>` are players. */
const RIGHTS: Record<string, string[]> = {
  mika: [READ, MANAGE],
  sanna: [READ, MANAGE],
  kalle: [READ, MANAGE],
  reader: [READ],
};
export const nameOf = (who: string) => who.charAt(0).toUpperCase() + who.slice(1);

function fakeTenants(url: string | URL | Request): Promise<Response> {
  const parsed = new URL(url instanceof Request ? url.url : url);
  const byId = /^\/internal\/tenants\/tenants\/([a-z0-9-]+)$/.exec(parsed.pathname)?.[1];
  const host = parsed.searchParams.get("host") ?? "";
  const found = byId ? Object.values(TENANTS).find((t) => t.tenant_id === byId) : TENANTS[host];
  return Promise.resolve(found ? Response.json(found) : new Response("{}", { status: 404 }));
}

function fakeAdmin(_url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const cookie = (init?.headers as Record<string, string> | undefined)?.cookie ?? "";
  const id = cookie.replace("lanstage_session=", "");
  if (RIGHTS[id] === undefined && !/^p\d+$/.test(id)) {
    return Promise.resolve(
      Response.json({ error: { code: "not_signed_in", message: "no" } }, { status: 401 }),
    );
  }
  return Promise.resolve(
    Response.json({
      user: { id: `u_${id}`, name: nameOf(id) },
      rights: RIGHTS[id] ?? [],
      superadmin: false,
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
    }),
  );
}

export const SERVICE_KEY = "matches-tests-service-key-at-least-32-bytes";
export const T0 = new Date("2026-10-29T16:00:00Z");

export interface World {
  pool: pg.Pool;
  app: FastifyInstance;
  store: MemoryStreamStore;
  deps: AppDeps;
  now: Date;
  /** A person's call on an event's hostname (`who` is a session id, or null). */
  call(
    who: string | null,
    method: Method,
    url: string,
    body?: unknown,
    o?: { host?: string; key?: string },
  ): Promise<LightMyRequestResponse>;
  /** A module's call to /internal/matches/ (`tournament` by default). */
  internal(
    method: Method,
    url: string,
    body?: unknown,
    o?: { tenant?: string; module?: string; key?: string },
  ): Promise<LightMyRequestResponse>;
  /** The matches events sent to an event's stream so far. */
  events(tenant?: string): Event[];
}

let keys = 0;
export const key = () => `k-${String(++keys).padStart(8, "0")}`;

export async function world(
  pool: pg.Pool,
  o: Pick<AppDeps, "devTools" | "language"> = {},
): Promise<World> {
  const db = poolDb(pool);
  const store = new MemoryStreamStore();
  const outbox = new Outbox(new Bus(store, "matches"), db);
  const w = { now: T0 } as World;
  const deps: AppDeps = {
    db,
    outbox,
    rights: new RightsChecker(new AdminClient("http://admin", { fetch: fakeAdmin })),
    tenants: new TenantResolver({ tenantsUrl: "http://tenants", fetch: fakeTenants }),
    service: new ServiceIdentity({ module: "matches", key: SERVICE_KEY }),
    health: createHealth({ module: "matches", version: "dev", checks: {} }),
    log: createLogger("matches"),
    now: () => w.now,
    ...o,
  };
  const app = buildApp(deps);
  await app.ready();
  return Object.assign(w, {
    pool,
    app,
    store,
    deps,
    call: (who, method, url, body, o = {}) =>
      app.inject({
        method,
        url,
        headers: {
          host: o.host ?? "demo.test",
          ...(who === null ? {} : { cookie: `lanstage_session=${who}` }),
          ...(method === "GET" ? {} : { "idempotency-key": o.key ?? key() }),
        },
        ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
      }),
    internal: (method, url, body, o = {}) => {
      const caller = new ServiceIdentity({ module: o.module ?? "tournament", key: SERVICE_KEY });
      const sep = url.includes("?") ? "&" : "?";
      return app.inject({
        method,
        url: `${url}${sep}tenant_id=${o.tenant ?? "demo"}`,
        headers: {
          host: "matches:8080",
          ...caller.headers("matches"),
          ...(method === "GET" ? {} : { "idempotency-key": o.key ?? key() }),
        },
        ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
      });
    },
    events: (tenant = "demo") =>
      (store.streams.get(`t:${tenant}:events:matches`) ?? []).map(
        ([, fields]) => JSON.parse(fields.event ?? fields.data ?? "{}") as Event,
      ),
  } satisfies Omit<World, "now">);
}

export const json = (r: LightMyRequestResponse) => r.json<Record<string, unknown>>();
export const errorCode = (r: LightMyRequestResponse) =>
  (json(r).error as { code?: string } | undefined)?.code;

/** `n` players p1..pn as the owner signs them up. */
export const players = (n: number, from = 1) =>
  Array.from({ length: n }, (_, i) => ({
    user_id: `u_p${i + from}`,
    discord_user_id: `1000000000000${String(i + from).padStart(5, "0")}`,
    name: `Player ${i + from}`,
  }));

/** A run made by the tournament; answers its Run. */
export async function createRun(w: World, body: Record<string, unknown> = {}, tenant = "demo") {
  const r = await w.internal(
    "POST",
    "/internal/matches/runs",
    {
      purpose: "tournament_session",
      game: { id: "g_demo", name: "Demo Game" },
      mode: "one_match",
      entrants: players(4),
      ...body,
    },
    { tenant },
  );
  if (r.statusCode !== 201) throw new Error(`create failed: ${r.statusCode} ${r.body}`);
  return json(r).run as RunJson;
}

export interface RunJson {
  id: string;
  state: string;
  revision: number;
  steps: { step: string; state: string; taken_by: { name: string } | null; undoable: boolean }[];
  entrants: { id: string; user_id: string | null; name: string }[];
  teams: {
    id: string;
    name: string;
    formed_by: string;
    members: { entrant_id: string; pinned: boolean }[];
  }[];
  leftovers: string[];
  keep_apart: [string, string][];
  matches: {
    id: string;
    round: number;
    label: string;
    state: string;
    sides: { side_id: string; entrant_ids: string[] }[];
    steps: { step: string; state: string }[];
    winner: string | null;
    games: { number: number; result: string[] }[];
    runner: { name: string } | null;
  }[];
  rounds: { number: number; seed: string }[];
  format: { rounds: unknown[] } | null;
  seed: string | null;
  seeding: string[] | null;
  runner: { user_id: string; name: string } | null;
  next_round_open: boolean;
  placements: { place: number | null; side_id: string; entrant_ids: string[] }[] | null;
  requests: { id: string; kind: string; state: string; not_moved?: unknown[] }[];
  rooms: { room_key: string; channel_id: string; name: string }[];
}

export const runOf = (r: LightMyRequestResponse) => json(r).run as RunJson;
export const step = (run: RunJson, name: string) => run.steps.find((s) => s.step === name);
