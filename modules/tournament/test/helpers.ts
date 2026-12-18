/** The tournament app on a real Postgres (RLS needs one), with the bus in memory and fakes for the rest. */
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import {
  AdminClient,
  Bus,
  Outbox,
  RightsChecker,
  SecretBox,
  ServiceIdentity,
  TenantResolver,
  createHealth,
  createLogger,
  runMigrations,
} from "@canccu/kit";
import type { Event, TenantContext } from "@canccu/kit";
import { MemoryEventFiles, MemoryStreamStore, requireTestDatabase } from "@canccu/kit/testing";
import { buildApp } from "../src/app.js";
import { MIGRATIONS_DIR, poolDb } from "../src/db.js";
import { CREW, RUN_MANAGE, RUN_READ, SETTINGS } from "../src/http.js";
import type { CatalogueGame, GameLinks, Games } from "../src/games.js";
import { artFromLink } from "../src/games.js";
import type { AppDeps } from "../src/http.js";
import type { AuditEntry } from "../src/audit.js";
import { FakeReader } from "../src/fake-reader.js";
import { artImage } from "./art-image.js";
import { FakeCodec, fakeFetcher } from "./fake-footage.js";
import { FakeMatches } from "./fake-matches.js";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Tests run only on a database named `*_test` (the harness refuses any other). */
export const DATABASE_URL = process.env.CANCCU_DATABASE_URL;

const TABLES = [
  "tournament_file_drops",
  "tournament_test_runs",
  "tournament_test_cleanups",
  "tournament_footage_settings",
  "tournament_footage",
  "tournament_dev_readings",
  "tournament_reads",
  "tournament_reader",
  "tournament_result_versions",
  "tournament_game_names",
  "tournament_sheets",
  "tournament_screens",
  "tournament_seen",
  "tournament_history",
  "tournament_photos",
  "tournament_finalists",
  "tournament_points",
  "tournament_matches",
  "tournament_join_requests",
  "tournament_interests",
  "tournament_registrations",
  "tournament_sessions",
  "tournament_tournaments",
  "tournament_idempotency",
  "tournament_outbox",
  "tournament_outbox_tenants",
  "tournament_tenants",
  "tournament_migrations",
];

export const TRUNCATE = `TRUNCATE ${TABLES.filter((t) => t !== "tournament_migrations").join(", ")}`;

/**
 * The tests' database beside `*_test`, named `*_c_test`, whose default collation is C: there
 * Postgres's `lower()` leaves a non-ASCII letter as it is, so a name lowercased in JS and one
 * lowercased in SQL no longer meet (#1021). Made once, like the test database itself.
 */
async function cCollated(): Promise<string> {
  const admin = new pg.Client({ connectionString: DATABASE_URL });
  await admin.connect();
  try {
    await requireTestDatabase(admin);
    const { rows } = await admin.query(
      `SELECT regexp_replace(current_database(), '_test$', '_c_test') AS name`,
    );
    const name = (rows[0] as { name: string }).name;
    const made = await admin.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [name]);
    if (made.rowCount === 0)
      await admin.query(`CREATE DATABASE "${name}" TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C'`);
    const url = new URL(DATABASE_URL ?? "");
    url.pathname = `/${name}`;
    return url.toString();
  } finally {
    await admin.end();
  }
}

/** `collation: "C"` runs on the C-collated database (`cCollated`) instead of the test one. */
export async function freshDatabase(o: { collation?: "C" } = {}): Promise<pg.Pool> {
  const url = o.collation === "C" ? await cCollated() : DATABASE_URL;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  try {
    await requireTestDatabase(admin);
    await admin.query(`DROP TABLE IF EXISTS ${TABLES.join(", ")} CASCADE`);
    await runMigrations(admin, MIGRATIONS_DIR, { ledger: "tournament_migrations", lock: 11 });
  } finally {
    await admin.end();
  }
  return new pg.Pool({ connectionString: url, max: 20 });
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
  "closed.test": ctx("closed", { admin_access: "restricted" }),
};

/** The event's catalogue as the games module answers; `null` is a games module that is silent. */
export const FAKE_CATALOGUE: CatalogueGame[] = [
  { id: "g_demo", name: "Demo Game", cover_url: null },
  { id: "g_arena", name: "Demo Arena", cover_url: "/files/demo/games/arena.png" },
];

/**
 * Sessions by id: `lead` (the tournament_lead preset), `mika` and `sanna` (tournament_crew),
 * `reader` signed in with no right, `stranger` signed in but no member of the event, and players
 * `p<n>`, members without rights.
 */
const RIGHTS: Record<string, string[]> = {
  lead: [SETTINGS, CREW, RUN_READ, RUN_MANAGE],
  mika: [CREW, RUN_READ, RUN_MANAGE],
  sanna: [CREW, RUN_READ, RUN_MANAGE],
  reader: [],
  stranger: [],
  // An event admin with the integrations right only (the reader's key).
  admin: ["admin.integrations.write"],
};
/** Gives `who` rights in this test file: a player who is also crew (the privacy sweep). */
export const grantRights = (who: string, rights: string[]) => {
  RIGHTS[who] = rights;
};
/** Display names a test file gives its people instead of the made-up one (the privacy sweep). */
export const NAMES: Record<string, string> = {};
export const nameOf = (who: string) =>
  NAMES[who] ??
  (/^p\d+$/.test(who) ? `Player ${who.slice(1)}` : who.charAt(0).toUpperCase() + who.slice(1));
export const discordOf = (who: string) =>
  `1000000000000${String(Number(who.replace(/\D/g, "") || "0")).padStart(5, "0")}`;

function fakeTenants(url: string | URL | Request): Promise<Response> {
  const parsed = new URL(url instanceof Request ? url.url : url);
  const byId = /^\/internal\/tenants\/tenants\/([a-z0-9-]+)$/.exec(parsed.pathname)?.[1];
  const host = parsed.searchParams.get("host") ?? "";
  const found = byId ? Object.values(TENANTS).find((t) => t.tenant_id === byId) : TENANTS[host];
  return Promise.resolve(found ? Response.json(found) : new Response("{}", { status: 404 }));
}

function fakeAdmin(_url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const cookie = (init?.headers as Record<string, string> | undefined)?.cookie ?? "";
  const id = cookie.replace("canccu_session=", "");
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

export const TEST_SECRETS = new SecretBox(new Map([[1, Buffer.alloc(32, 7)]]), 1);

export const SERVICE_KEY = "tournament-tests-service-key-at-least-32-bytes";
/** A Thursday evening in the event's zone (16:00Z is 18:00 in Helsinki). */
export const T0 = new Date("2026-10-29T16:00:00Z");
export const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

export interface World {
  pool: pg.Pool;
  /** The event's files; `moves` and `moveAll()` stand in for an event with its own bucket. */
  files: MemoryEventFiles;
  app: FastifyInstance;
  store: MemoryStreamStore;
  deps: AppDeps;
  matches: FakeMatches;
  /** What the art chain was asked for, by name. */
  artAsked: string[];
  /** The art links read for a copy, in order. */
  artRead: string[];
  /** What reading an art link answers: an image's bytes, or null (a link that cannot be read). */
  artBytes: Buffer | null;
  /** Null: the games module does not answer. */
  catalogue: CatalogueGame[] | null;
  /** The catalogue entries' store and wiki links and notes, as a member reads them (#1267). */
  gameLinks: Map<string, GameLinks>;
  linksAsked: { id: string; cookie: string }[];
  now: Date;
  /** The series of the event cloned into: source event id → whether the caller is its admin. */
  series: Record<string, boolean>;
  /** Run inside the series lookup, before it answers: a test's way into the clone's race window. */
  inSeries: (() => Promise<void>) | null;
  /** Bytes reserved on the event's quota so far. */
  reserved: number;
  reader: FakeReader;
  audits: AuditEntry[];
  /** ffmpeg's stand-in, and what each link's host answers (fake-footage.ts). */
  codec: FakeCodec;
  links: Map<string, { type: string; body: Buffer }>;
  /** A person's call on an event's hostname (`who` is a session id, or null). */
  call(
    who: string | null,
    method: Method,
    url: string,
    body?: unknown,
    o?: { host?: string; key?: string },
  ): Promise<LightMyRequestResponse>;
  /** The tournament events sent to an event's stream so far. */
  events(tenant?: string): Event[];
  typed(type: string, tenant?: string): Event[];
}

let keys = 0;
export const key = () => `k-${String(++keys).padStart(8, "0")}`;

export async function world(pool: pg.Pool): Promise<World> {
  const db = poolDb(pool);
  const store = new MemoryStreamStore();
  const outbox = new Outbox(new Bus(store, "tournament"), db);
  const matches = new FakeMatches();
  const reader = new FakeReader();
  const audits: AuditEntry[] = [];
  const codec = new FakeCodec();
  const links = new Map<string, { type: string; body: Buffer }>();
  const w = {
    now: T0,
    reserved: 0,
    series: {},
    inSeries: null,
    artAsked: [],
    artRead: [],
    artBytes: await artImage(460, 215),
    catalogue: FAKE_CATALOGUE,
    gameLinks: new Map(),
    linksAsked: [],
  } as unknown as World;
  const games: Games = {
    catalogue: () => Promise.resolve(w.catalogue),
    links: (_host, cookie, id) => {
      w.linksAsked.push({ id, cookie });
      return Promise.resolve(w.gameLinks.get(id) ?? null);
    },
    art: (name, link) => {
      w.artAsked.push(name);
      return Promise.resolve(
        link === null ? `https://art.test/${name.replace(/\s+/g, "-")}.jpg` : artFromLink(link),
      );
    },
    fetchArt: (url) => {
      w.artRead.push(url);
      return Promise.resolve(w.artBytes);
    },
  };
  const filesDir = await mkdtemp(join(tmpdir(), "tournament-files-"));
  const files = new MemoryEventFiles("tournament", filesDir);
  const deps: AppDeps = {
    db,
    outbox,
    rights: new RightsChecker(new AdminClient("http://admin", { fetch: fakeAdmin })),
    tenants: new TenantResolver({ tenantsUrl: "http://tenants", fetch: fakeTenants }),
    service: new ServiceIdentity({ module: "tournament", key: SERVICE_KEY }),
    health: createHealth({ module: "tournament", version: "dev", checks: {} }),
    log: createLogger("tournament"),
    now: () => w.now,
    matches,
    games,
    people: (userId) => Promise.resolve({ discord_user_id: discordOf(userId) }),
    members: (_tenant, userId) => Promise.resolve(userId !== "u_stranger"),
    filesDir,
    files,
    series: async (_host, cookie) => {
      await w.inSeries?.();
      return cookie.includes("canccu_session=lead")
        ? Object.entries(w.series).map(([id, admin]) => ({
            id,
            name: `Event ${id}`,
            caller_is_admin: admin,
          }))
        : [];
    },
    storage: {
      module: "tournament",
      reserve: (bytes) => {
        w.reserved += bytes;
        return Promise.resolve();
      },
      release: (bytes) => {
        w.reserved -= bytes;
        return Promise.resolve();
      },
      repair: () => Promise.resolve(),
    },
    secrets: TEST_SECRETS,
    readerFor: reader.for,
    codec,
    fetchLink: fakeFetcher(links),
    audit: (entry) => {
      audits.push(entry);
      return Promise.resolve();
    },
  };
  matches.deps = deps;
  const app = buildApp(deps);
  await app.ready();
  const events = (tenant = "demo") =>
    (store.streams.get(`t:${tenant}:events:tournament`) ?? []).map(
      ([, fields]) => JSON.parse(fields.event ?? fields.data ?? "{}") as Event,
    );
  return Object.assign(w, {
    pool,
    files,
    app,
    store,
    deps,
    matches,
    reader,
    audits,
    codec,
    links,
    call: (who, method, url, body, o = {}) =>
      app.inject({
        method,
        url,
        headers: {
          host: o.host ?? "demo.test",
          ...(who === null ? {} : { cookie: `canccu_session=${who}` }),
          ...(method === "GET" ? {} : { "idempotency-key": o.key ?? key() }),
        },
        ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
      }),
    events,
    typed: (type, tenant = "demo") => events(tenant).filter((e) => e.type === type),
  } satisfies Omit<
    World,
    | "now"
    | "reserved"
    | "series"
    | "inSeries"
    | "artAsked"
    | "artRead"
    | "artBytes"
    | "catalogue"
    | "gameLinks"
    | "linksAsked"
  >);
}

export const json = (r: LightMyRequestResponse) => r.json<Record<string, unknown>>();
export const errorCode = (r: LightMyRequestResponse) =>
  (json(r).error as { code?: string } | undefined)?.code;

export interface SessionJson {
  id: string;
  tournament_id: string;
  tournament: { id: string; name: string };
  name: string;
  status: string;
  run_id: string;
  registered_count: number;
  revision: number;
  matches: { id: string; label: string }[];
  teams_left: number;
  registration_reopened_until: string | null;
  starts_at: string;
  registration_closes_at: string;
  places: number | null;
  [k: string]: unknown;
}

export const sessionOf = (r: LightMyRequestResponse) => json(r).session as SessionJson;

/** A session made by the lead, sign-up open now and closing in an hour, starting in 90 minutes. */
export async function createSession(
  w: World,
  body: Record<string, unknown> = {},
): Promise<SessionJson> {
  const r = await w.call("lead", "POST", "/api/tournament/sessions", {
    game: { id: "g_demo", name: "Demo Game" },
    label: "",
    starts_at: at(90).toISOString(),
    registration_closes_at: at(60).toISOString(),
    mode: "one_match",
    ...body,
  });
  if (r.statusCode !== 201) throw new Error(`create failed: ${r.statusCode} ${r.body}`);
  return sessionOf(r);
}

/** Signs players up: `who` are session ids such as `p1`. */
export async function signUp(w: World, session: string, ...who: string[]) {
  for (const p of who) {
    const r = await w.call(p, "PUT", `/api/tournament/sessions/${session}/registration/me`, {
      registered: true,
    });
    if (r.statusCode !== 200) throw new Error(`sign-up failed: ${r.statusCode} ${r.body}`);
  }
}

/** Runs the scheduler once, at the world's time. */
export async function tick(w: World): Promise<void> {
  const { runSchedule } = await import("../src/schedule.js");
  await runSchedule(w.deps, "demo");
}
