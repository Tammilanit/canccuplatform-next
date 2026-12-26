/** The games app on a real Postgres (RLS needs one), with the bus in memory and fakes for the rest. */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import sharp from "sharp";
import { pictures } from "@lanstage/kit/art";
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import {
  AdminClient,
  KitError,
  Bus,
  Outbox,
  RightsChecker,
  ServiceIdentity,
  TenantResolver,
  createHealth,
  createLogger,
  runMigrations,
  withTenant,
} from "@lanstage/kit";
import type { Event, SqlClient, TenantContext } from "@lanstage/kit";
import { MemoryStreamStore, requireTestDatabase } from "@lanstage/kit/testing";
import { buildApp } from "../src/app.js";
import type { AuditEntry } from "../src/audit.js";
import { MemoryCache } from "../src/cache.js";
import { handleBotEvent } from "../src/consumer.js";
import { MIGRATIONS_DIR, poolDb } from "../src/db.js";
import type { Db } from "../src/db.js";
import { IGNORE, MODERATE, NOTES, SETTINGS_READ, SETTINGS_WRITE } from "../src/http.js";
import type { AppDeps } from "../src/http.js";
import type { Hearing } from "../src/person.js";
import { fileSource, refreshList } from "../src/list.js";
import type { ListSource } from "../src/list.js";
import { DEFAULT_RULE } from "../src/surges.js";
import type { SurgeRule } from "../src/surge-rule.js";

export const DATABASE_URL = process.env.LANSTAGE_DATABASE_URL;

const TABLES = [
  "games_list",
  "games_list_state",
  "games_art",
  "games_entries",
  "games_event",
  "games_outbox",
  "games_outbox_tenants",
  "games_tenants",
  "games_minutes",
  "games_surges",
  "games_migrations",
];

/** The demo event's stand-in for Discord's list (events/demo/games-list.json, O5). */
export const STAND_IN = new URL("../../../events/demo/games-list.json", import.meta.url).pathname;
export const RACING = "g_100000000000000001";
export const PILOTS = "g_100000000000000002";
export const BLOCKS = "g_100000000000000003";
export const ARENA = "g_100000000000000004";
export const KART = "g_100000000000000005";
/** The stand-in's tool, the one to ignore. */
export const PAINTER = "g_100000000000000006";
export const DELVERS = "g_100000000000000007";

export async function freshDatabase(): Promise<pg.Pool> {
  const admin = new pg.Client({ connectionString: DATABASE_URL });
  await admin.connect();
  try {
    await requireTestDatabase(admin);
    await admin.query(`DROP TABLE IF EXISTS ${TABLES.join(", ")} CASCADE`);
    await runMigrations(admin, MIGRATIONS_DIR, { ledger: "games_migrations", lock: 6 });
  } finally {
    await admin.end();
  }
  return new pg.Pool({ connectionString: DATABASE_URL, max: 20 });
}

/** Every table but the ledger and the list, which a test keeps or refreshes itself. */
export const TRUNCATE = `TRUNCATE games_entries, games_event, games_outbox, games_outbox_tenants, games_tenants, games_art, games_minutes, games_surges`;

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
  "closed.test": ctx("closed", { info_page_mode: "sign_in" }),
  "draft.test": ctx("draft", { status: "draft" }),
  "venue.test": ctx("venue", { info_page_mode: "venue_only" }),
  "archived.test": ctx("archived", { status: "archived" }),
  "off.test": ctx("off", { flags: { "games.enabled": false } }),
  // The hub's menu leaves out a module that is off (#1555).
  "nofood.test": ctx("nofood", { flags: { "pizza.enabled": false } }),
  "noplay.test": ctx("noplay", { flags: { "tournament.enabled": false } }),
  // A superadmin approved its LAN wiki's hostname (contracts/tenants.md, Approved LAN hostnames).
  "lan.test": ctx("lan", { wiki_lan_hostname: "wiki.lan.example.org" }),
};

const RIGHTS: Record<string, string[]> = {
  admin: [MODERATE, IGNORE, NOTES, SETTINGS_READ, SETTINGS_WRITE],
  moderator: [MODERATE],
  /** Tries surge settings in the preview but saves none (#1266). */
  previewer: [MODERATE, SETTINGS_READ],
  crew: [IGNORE, NOTES],
  lead: [MODERATE, IGNORE, NOTES, "games.settings.write"], // games_lead (#746)
  /** The Games page's narrow crew (#1266): the ignore right alone, the notes right alone. */
  ignorer: [IGNORE],
  noter: [NOTES],
  member: [],
  /** Signed in, but a member of another event only. */
  other: [],
};

function fakeTenants(url: string | URL | Request): Promise<Response> {
  const parsed = new URL(url instanceof Request ? url.url : url);
  const byId = /^\/internal\/tenants\/tenants\/([a-z0-9-]+)$/.exec(parsed.pathname)?.[1];
  const host = parsed.searchParams.get("host") ?? "";
  const found = byId ? Object.values(TENANTS).find((t) => t.tenant_id === byId) : TENANTS[host];
  return Promise.resolve(found ? Response.json(found) : new Response("{}", { status: 404 }));
}

/** Admin's settings of games per event, as `PUT /api/admin/settings/games` keeps them. */
export const ADMIN_SETTINGS: {
  version: number;
  values: Record<string, unknown>;
  puts: unknown[];
  down: boolean;
} = { version: 0, values: {}, puts: [], down: false };

function fakeSettings(method: string, init?: RequestInit): Promise<Response> {
  if (ADMIN_SETTINGS.down) return Promise.resolve(new Response("{}", { status: 503 }));
  if (method === "PUT") {
    const body = JSON.parse(init?.body as string) as {
      settings_version: number;
      values: Record<string, unknown>;
    };
    ADMIN_SETTINGS.puts.push(body);
    if (body.settings_version !== ADMIN_SETTINGS.version)
      return Promise.resolve(
        Response.json({ error: { code: "version_conflict", message: "stale" } }, { status: 409 }),
      );
    ADMIN_SETTINGS.version += 1;
    ADMIN_SETTINGS.values = body.values;
  }
  return Promise.resolve(
    Response.json({
      module: "games",
      settings_version: ADMIN_SETTINGS.version,
      values: ADMIN_SETTINGS.values,
      groups: [],
    }),
  );
}

function fakeAdmin(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const path = new URL(url instanceof Request ? url.url : url).pathname;
  const cookie = (init?.headers as Record<string, string> | undefined)?.cookie ?? "";
  const id = cookie.replace("lanstage_session=", "");
  if (RIGHTS[id] === undefined) {
    return Promise.resolve(
      Response.json({ error: { code: "not_signed_in", message: "no" } }, { status: 401 }),
    );
  }
  if (path === "/api/admin/settings/games") return fakeSettings(init?.method ?? "GET", init);
  return Promise.resolve(
    Response.json({
      user: { id: `u_${id}`, name: id },
      rights: RIGHTS[id],
      superadmin: false,
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
    }),
  );
}

export const T0 = new Date("2026-12-18T16:00:00Z");
export const SERVICE_KEY = "test-service-key-for-games-0123456789";

export interface World {
  pool: pg.Pool;
  db: Db;
  app: FastifyInstance;
  deps: AppDeps;
  store: MemoryStreamStore;
  audit: AuditEntry[];
  cache: MemoryCache;
  /** The bot's player-minutes and Notify's followers per event; null: the module does not answer. */
  played: Map<string, Map<string, number> | null>;
  followers: Map<string, Map<string, number> | null>;
  /** The event's surge settings as admin answers them; null: admin does not; absent: defaults. */
  rule: Map<string, SurgeRule | null>;
  /** The event's language as admin's settings hold it; null: admin does not answer; absent: en. */
  language: Map<string, string | null>;
  now: Date;
  call(
    who: string | null,
    method: InjectOptions["method"],
    url: string,
    body?: unknown,
    host?: string,
  ): Promise<LightMyRequestResponse>;
  /** The bot's minute counts reach games, as `bot.activities.counted` on the event's stream. */
  counted(
    tenant: string,
    activities: { application_id: string | null; name: string; players?: number }[],
  ): Promise<void>;
  events(tenant?: string): Event[];
  tx<T>(tenant: string, fn: (c: SqlClient) => Promise<T>): Promise<T>;
  refresh(source?: ListSource): Promise<unknown>;
  /** What an art link answers (a missing link answers nothing), and the links asked. */
  art: Map<string, Buffer>;
  fetched: string[];
  /** The quota: what is reserved now, and whether it refuses. */
  quota: { used: number; refuse: boolean };
  filesDir: string;
  /** A wiki page's status by URL (null: a timeout), the addresses per host, the pages asked. */
  pages: Map<string, number | null>;
  hosts: Map<string, string[]>;
  asked: { url: string; address: string }[];
  slept: number[];
  /** Notify's follows per user id (null: Notify does not answer) and the bot's players per game. */
  follows: Map<string, Set<string> | null>;
  players: Map<string, { names: string[]; count: number }>;
  /** How each user hears a followed game in Notify (null: Notify refuses the save). */
  hearing: Map<string, Hearing | null>;
}

/** The session's user; the Cookie header may carry the person's language choice beside it. */
const userOf = (cookie: string): string =>
  `u_${/(?:^|;\s*)lanstage_session=([^;]*)/.exec(cookie)?.[1] ?? ""}`;

export async function world(pool: pg.Pool): Promise<World> {
  const db = poolDb(pool);
  const store = new MemoryStreamStore();
  const outbox = new Outbox(new Bus(store, "games"), db);
  const audit: AuditEntry[] = [];
  const w = {
    now: T0,
    played: new Map(),
    followers: new Map(),
    rule: new Map(),
    language: new Map(),
    art: new Map(),
    fetched: [],
    quota: { used: 0, refuse: false },
    filesDir: mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "games-files-")),
    pages: new Map(),
    hosts: new Map(),
    asked: [],
    slept: [],
    follows: new Map(),
    players: new Map(),
    hearing: new Map(),
  } as unknown as World;
  const cache = new MemoryCache(() => w.now.getTime());
  const service = new ServiceIdentity({ module: "games", key: SERVICE_KEY });
  const admin = new AdminClient("http://admin", { fetch: fakeAdmin });
  Object.assign(ADMIN_SETTINGS, { version: 0, values: {}, puts: [], down: false });
  const deps: AppDeps = {
    db,
    outbox,
    admin,
    rights: new RightsChecker(admin),
    tenants: new TenantResolver({ tenantsUrl: "http://tenants", fetch: fakeTenants }),
    service,
    audit: (e) => {
      audit.push(e);
      return Promise.resolve();
    },
    reads: {
      played: (t) => Promise.resolve(w.played.has(t) ? (w.played.get(t) ?? null) : new Map()),
      followers: (t) =>
        Promise.resolve(w.followers.has(t) ? (w.followers.get(t) ?? null) : new Map()),
    },
    cache,
    files: {
      dir: w.filesDir,
      storage: {
        module: "games",
        reserve: (bytes) => {
          if (w.quota.refuse) {
            return Promise.reject(
              new KitError("over the quota", { status: 413, code: "storage_quota_exceeded" }),
            );
          }
          w.quota.used += bytes;
          return Promise.resolve();
        },
        release: (bytes) => {
          w.quota.used -= bytes;
          return Promise.resolve();
        },
        repair: () => Promise.resolve(),
      },
    },
    art: {
      fetch: (url) => {
        w.fetched.push(url);
        return Promise.resolve(w.art.get(url) ?? null);
      },
      pictures: pictures(sharp),
    },
    outbound: {
      resolve: (host) => Promise.resolve(w.hosts.get(host) ?? ["93.184.215.14"]),
      status: (url, address) => {
        w.asked.push({ url: url.href, address });
        return Promise.resolve(w.pages.has(url.href) ? (w.pages.get(url.href) ?? null) : 200);
      },
      refusedHosts: ["signin.example.test"],
      sleep: (ms) => {
        w.slept.push(ms);
        return Promise.resolve();
      },
    },
    person: {
      follows: (a) => {
        const had = w.follows.get(userOf(a.cookie));
        return Promise.resolve(had === null ? null : new Set(had ?? []));
      },
      follow: (a, gameId, on) => {
        const user = userOf(a.cookie);
        const had = w.follows.get(user);
        if (had === null) return Promise.resolve(false);
        const set = new Set(had ?? []);
        if (on) set.add(gameId);
        else set.delete(gameId);
        w.follows.set(user, set);
        return Promise.resolve(true);
      },
      players: (_a, gameId) => Promise.resolve(w.players.get(gameId) ?? null),
      hearing: (a) => {
        const h = w.hearing.get(userOf(a.cookie));
        return Promise.resolve(h === undefined ? { push: true, discord_dm: false } : h);
      },
      setHearing: (a, h) => {
        const user = userOf(a.cookie);
        if (w.hearing.get(user) === null) return Promise.resolve(false);
        w.hearing.set(user, h);
        return Promise.resolve(true);
      },
    },
    // Sessions are bound to one event; `other` is a member of another one.
    members: (_tenant, session) => Promise.resolve(session.userId !== "u_other"),
    surgeRule: (t) => {
      const r = w.rule.has(t) ? w.rule.get(t) : DEFAULT_RULE;
      return r === null || r === undefined
        ? Promise.reject(new Error("admin is down"))
        : Promise.resolve(r);
    },
    language: (t) => {
      const lang = w.language.has(t) ? w.language.get(t) : "en";
      return lang === null || lang === undefined
        ? Promise.reject(new Error("admin is down"))
        : Promise.resolve(lang);
    },
    health: createHealth({ module: "games", version: "dev", checks: {} }),
    log: createLogger("games"),
    now: () => w.now,
  };
  const app = buildApp(deps);
  await app.ready();
  let seq = 0;
  return Object.assign(w, {
    pool,
    db,
    app,
    deps,
    store,
    audit,
    cache,
    call: (
      who: string | null,
      method: InjectOptions["method"],
      url: string,
      body?: unknown,
      host = "demo.test",
    ) => {
      const headers: Record<string, string> = { host };
      if (who !== null) headers.cookie = `lanstage_session=${who}`;
      if (body !== undefined) headers["content-type"] = "application/json";
      return app.inject({
        method: method ?? "GET",
        url,
        headers,
        ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
      });
    },
    counted: async (
      tenant: string,
      activities: { application_id: string | null; name: string; players?: number }[],
    ) => {
      seq += 1;
      const e = {
        id: `e${seq}`,
        type: "bot.activities.counted",
        source: "bot",
        tenant,
        data: {
          counted_at: w.now.toISOString(),
          interval_seconds: 60,
          activities: activities.map((a) => ({ players: 1, ...a })),
        },
      } as unknown as Event;
      await withTenant(tenant, () => handleBotEvent(deps, e));
    },
    events: (tenant = "demo") =>
      (store.streams.get(`t:${tenant}:events:games`) ?? []).map(
        ([, fields]) => JSON.parse(fields.event ?? "{}") as Event,
      ),
    tx: <T>(tenant: string, fn: (c: SqlClient) => Promise<T>) =>
      withTenant(tenant, () => db.tenant(fn)),
    refresh: (source: ListSource = fileSource(STAND_IN)) =>
      refreshList((fn) => db.global(fn), source, w.now),
  });
}

export const types = (events: Event[]): string[] => events.map((e) => e.type);

/** A picture of `width` × `height` as a source would send it. */
export const picture = (width: number, height: number): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: "#336699" } })
    .jpeg()
    .toBuffer();

/** One number a test reads straight from Postgres. */
export async function scalar(pool: pg.Pool, sql: string): Promise<unknown> {
  const { rows } = await pool.query<Record<string, unknown>>(sql);
  return Object.values(rows[0] ?? {})[0];
}
