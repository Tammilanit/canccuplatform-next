/**
 * The screen module's Fastify app: health, tenancy, and the device, pairing, heartbeat, moving,
 * registry, zone, assignment, playlist, schedule, push, asset, ticker, photo, render-job and pin
 * routes, and the composed state.
 */
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import multipart from "@fastify/multipart";
import Fastify from "fastify";
import type { FastifyInstance, FastifyServerOptions } from "fastify";
import { FILES_ROOT, Outbox, createHealth, postgresCheck } from "@lanstage/kit";
import type {
  Bus,
  CheckFn,
  Event,
  Health,
  Logger,
  RightsChecker,
  ServiceIdentity,
  EventFiles,
  StorageQuota,
  StreamStore,
  TenantResolver,
} from "@lanstage/kit";
import { install, installServiceIdentity, installTenancy } from "@lanstage/kit/fastify";
import type { Audit } from "./audit.js";
import type { Db } from "./db.js";
import { ffprobe } from "./assets/probe.js";
import type { Ffprobe } from "./assets/probe.js";
import { assetRoutes } from "./assets/routes.js";
import { fileRoutes } from "./assets/serve.js";
import { MAX_UPLOAD_BYTES } from "./assets/upload.js";
import { versionRoutes } from "./assets/versions.js";
import { assignmentRoutes } from "./assignments.js";
import { previewRoutes } from "./preview/routes.js";
import { composeRoutes } from "./compose/routes.js";
import { noSources } from "./compose/sources.js";
import type { Sources } from "./compose/sources.js";
import { deviceRoutes } from "./devices.js";
import type { Settings } from "./health.js";
import { heartbeatRoutes } from "./heartbeat.js";
import type { Kv } from "./kv.js";
import { notFound } from "./http.js";
import { motionRoutes } from "./motion-routes.js";
import type { SettingsWrite } from "./motion-routes.js";
import { movingRoutes } from "./moving.js";
import { pairingRoutes } from "./pairing.js";
import { photoRoutes } from "./photos.js";
import { BundleStore, bundlesDir } from "./pins/bundles.js";
import { pinRoutes } from "./pins/routes.js";
import { PLAYER_DIR, playerRoutes } from "./player.js";
import { PushHub } from "./push/hub.js";
import { streamRoutes } from "./push/routes.js";
import { zoneViewRoutes } from "./push/zone-routes.js";
import { MemoryFanout, MemoryZoneStore } from "./push/store.js";
import type { Fanout, ZoneStore } from "./push/store.js";
import { playlistRoutes } from "./content/playlists.js";
import { pushRoutes } from "./content/push.js";
import { scheduleRoutes } from "./content/schedules.js";
import type { RenderQueue } from "./render/queue.js";
import { FEEDS, feedLag } from "./compose/feed-lag.js";
import type { FeedLag } from "./compose/feed-lag.js";
import { REGISTRY_PREFIX, onSuperadminHost, registryRoutes } from "./registry.js";
import { renderRoutes } from "./render/routes.js";
import { studioRoutes } from "./studio/routes.js";
import type { StudioDeps } from "./studio/routes.js";
import { tickerRoutes } from "./ticker/routes.js";
import { zoneRoutes } from "./zones.js";
import { devRoutes } from "./dev-cleanup.js";
import { internalRoutes } from "./internal-routes.js";
import { readinessRoutes } from "./readiness.js";
import { ArtCache } from "./stage/art.js";
import { artRoutes } from "./stage/routes.js";

/** Module calls (internal-routes.ts): the caller's service identity, never a Host's event. */
const INTERNAL_PREFIX = "/internal/screen/";

export interface ScreenDeps {
  db: Db;
  kv: Kv;
  bus: Bus;
  rights: RightsChecker;
  audit: Audit;
  log?: Logger;
  tenants: TenantResolver;
  /** Checks the modules that call `/internal/screen/` (Moments); without it those paths are 404. */
  service?: ServiceIdentity;
  /** `LANSTAGE_SUPERADMIN_HOSTNAME`, the one host the device registry answers on. */
  superadminHost?: string;
  /** A dev server's tools (`LANSTAGE_VERSION=dev`): the test-run cleanup's paths (dev-cleanup.ts). */
  devTools?: boolean;
  health: Health;
  settings: Settings;
  storage: StorageQuota;
  /** Uploads that may move to the event's own bucket (#949; contracts/tenants.md, Event storage). */
  files: EventFiles;
  /** The shared files volume; tests point it at a temporary directory. */
  filesRoot?: string;
  ffprobe?: Ffprobe;
  /** For the YouTube oEmbed probe. */
  fetch?: typeof fetch;
  /** The fair render queue; main gives the Valkey one. */
  renderQueue: RenderQueue;
  now?: () => number;
  /** The agenda, tenants and theming reads behind the composed state; none in tests. */
  sources?: Sources;
  /** The platform version, for the default store below; `bundles.current` is what screens load. */
  bundleVersion?: string;
  /** The built player bundle; tests point it at a temporary directory. */
  playerDir?: string;
  /** The kept bundle versions; by default the store in `filesRoot` with this version. */
  bundles?: BundleStore;
  /** The zones' states and the fan-out between containers; main gives the Valkey ones. */
  push?: { zones: ZoneStore; fanout: Fanout };
  /** How often an open stream pings (15 s); tests shorten it. */
  streamPingMs?: number;
  /** Admin's own settings, for the event's language on Studio's pages; English without them. */
  adminSettings?: Settings;
  /** Admin's write of Screen's own settings, for the Motion card (src/motion-routes.ts). */
  writeSettings?: SettingsWrite;
  /** The event's public answer, for the Studio shell's header. */
  publicEvent?: StudioDeps["publicEvent"];
  /** The stage's game art (src/stage/art.ts); main reads covers through the edge, tests read none. */
  art?: ArtCache;
}

const ENGLISH: Settings = {
  ensure: () => Promise.resolve(),
  get: (_key, fallback) => fallback,
};

declare module "fastify" {
  interface FastifyInstance {
    /** This container's open push streams; main feeds it the bus. */
    pushHub: PushHub;
  }
}

/** How long a deck may wait for the renderer before health says `degraded` (contracts/screen.md, Health). */
const RENDER_WAIT_MS = 10 * 60_000;

/** `render`: degraded while any event's deck has waited over 10 minutes. */
export function renderCheck(queue: RenderQueue, now: () => number = Date.now): CheckFn {
  return async () => {
    const oldest = await queue.oldestWaiting();
    if (oldest === null || now() - oldest <= RENDER_WAIT_MS) return { status: "ok" };
    const minutes = Math.floor((now() - oldest) / 60_000);
    return { status: "degraded", detail: `a deck has waited ${minutes} minutes for the renderer` };
  };
}

/**
 * Under the kit's 2 s per check, so a ping that hangs (a lost streams connection queues it offline
 * and never rejects) is named here instead of the whole check timing out unnamed.
 */
const PING_TIMEOUT_MS = 1500;

function answersWithin(ping: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`no answer within ${ms / 1000} s`));
    }, ms);
  });
  return Promise.race([ping, late]).finally(() => {
    clearTimeout(timer);
  });
}

export function screenHealth(opts: {
  module: string;
  version: string;
  store: StreamStore;
  kv: Kv;
  query: () => Promise<unknown>;
  renderQueue: RenderQueue;
  /** The feeds' lag the zone builds note (feed-lag.ts); the container's own by default. */
  feedLag?: FeedLag;
}): Health {
  const lag = opts.feedLag ?? feedLag;
  return createHealth({
    module: opts.module,
    version: opts.version,
    checks: {
      // Pairing, commands and device health run on the key-value connection, not the streams'
      // one: either lost is Valkey down for this module. Both at once, so one slow connection
      // does not eat the other's time, and the detail names the one that failed.
      valkey: async () => {
        const [kv, bus] = await Promise.allSettled([
          answersWithin(opts.kv.ping(), PING_TIMEOUT_MS),
          answersWithin(opts.store.ping(), PING_TIMEOUT_MS),
        ]);
        const lost = (name: string, result: PromiseSettledResult<unknown>): string[] =>
          result.status === "rejected"
            ? [
                `${name} connection: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`,
              ]
            : [];
        const failed = [...lost("key-value", kv), ...lost("streams", bus)];
        if (failed.length > 0) throw new Error(failed.join("; "));
        return { status: "ok" };
      },
      postgres: postgresCheck(opts.query),
      // Readability only, as theming checks it: the shared volume is owned by root on today's
      // stack, and making it writable for uploads is deploy work (#241). A write check here
      // would mark the whole module down for a volume every read still works on.
      files: async () => {
        await access(FILES_ROOT, constants.R_OK | constants.X_OK);
        return { status: "ok" };
      },
      render: { run: renderCheck(opts.renderQueue), essential: false },
      // Each feed Screen reads, late or on time (#1493, O4): never down, see feed-lag.ts.
      ...Object.fromEntries(FEEDS.map((f) => [`feed_${f}`, { run: () => Promise.resolve(lag.check(f)), essential: false }])), // prettier-ignore
    },
  });
}

export function buildApp(deps: ScreenDeps): FastifyInstance {
  // One trusted hop, Caddy: request.ip is the address Caddy appended, never one a client sent.
  // The venue check depends on it (packages/kit-ts README, Access).
  const options: FastifyServerOptions = {
    logger: false,
    trustProxy: (_address: string, hop: number) => hop === 0,
  };
  const app = Fastify(options);
  install(app, { health: deps.health });
  // The platform hostnames are served for the registry alone; every other route needs an event.
  installTenancy(app, deps.tenants, { platformHosts: "serve", servicePrefix: INTERNAL_PREFIX });
  if (deps.service !== undefined)
    installServiceIdentity(app, deps.service, { prefix: INTERNAL_PREFIX });
  app.addHook("onRequest", async (request) => {
    const path = request.url.split("?")[0] ?? "";
    // The registry off its hostname is 404 here, before the body is parsed, so no body can make
    // it answer anything an unknown route would not.
    const hidden = path.startsWith(REGISTRY_PREFIX)
      ? !onSuperadminHost(deps.superadminHost, request.headers.host)
      : path.startsWith(INTERNAL_PREFIX)
        ? deps.service === undefined
        : request.tenant === null && path !== "/health";
    if (hidden) throw notFound();
    await Promise.resolve();
  });
  app.decorateRequest("device", null);
  app.decorateRequest("deviceToken", null);
  const fanout = deps.push?.fanout ?? new MemoryFanout();
  const zones = deps.push?.zones ?? new MemoryZoneStore(fanout, deps.now);
  const bundles =
    deps.bundles ??
    new BundleStore({
      dir: bundlesDir(deps.filesRoot ?? FILES_ROOT),
      current: deps.bundleVersion ?? "dev",
      playerDir: deps.playerDir ?? PLAYER_DIR,
    });
  const compose = {
    ...deps,
    fanout,
    zones,
    sources: deps.sources ?? noSources,
    bundles,
    // Every container sends what a failed flush left behind (main.ts's timer).
    outbox: new Outbox(deps.bus, deps.db, deps.log === undefined ? {} : { log: deps.log }),
    art: deps.art ?? new ArtCache(deps.kv, () => Promise.resolve(null)),
  };
  const push = {
    ...compose,
    contextOf: async (host: string) => {
      const found = await deps.tenants.resolve(host);
      return found.kind === "tenant" ? found.context : null;
    },
    tenantChanged: (event: Event) => {
      deps.tenants.handleEvent(event);
    },
  };
  const hub = new PushHub(push);
  app.decorate("pushHub", hub);
  pairingRoutes(app, deps);
  deviceRoutes(app, compose);
  heartbeatRoutes(app, deps);
  movingRoutes(app, deps);
  registryRoutes(app, deps);
  zoneRoutes(app, compose);
  assignmentRoutes(app, compose);
  previewRoutes(app, compose);
  playlistRoutes(app, deps);
  scheduleRoutes(app, deps);
  pushRoutes(app, deps);
  tickerRoutes(app, compose);
  composeRoutes(app, compose);
  playerRoutes(app, compose);
  pinRoutes(app, compose);
  motionRoutes(app, compose);
  studioRoutes(app, {
    ...compose,
    adminSettings: deps.adminSettings ?? ENGLISH,
  });
  streamRoutes(app, {
    ...push,
    hub,
    onPlaced: (tenant, zone, at) => {
      hub.plan(tenant, zone, at);
    },
  });
  if (deps.service !== undefined) devRoutes(app, deps);
  if (deps.service !== undefined) {
    internalRoutes(app, {
      ...compose,
      filesRoot: deps.filesRoot ?? FILES_ROOT,
      files: deps.files,
    });
    readinessRoutes(app, compose);
  }
  zoneViewRoutes(app, {
    ...push,
    rights: deps.rights,
    hub,
    onPlaced: (tenant, zone, at) => {
      hub.plan(tenant, zone, at);
    },
  });
  void app.register(multipart, {
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 4, fieldSize: 1024, parts: 5 },
  });
  const assets = {
    ...deps,
    filesRoot: deps.filesRoot ?? FILES_ROOT,
    ffprobe: deps.ffprobe ?? ffprobe(),
    fetch: deps.fetch ?? fetch,
    queue: deps.renderQueue,
    now: deps.now ?? Date.now,
  };
  assetRoutes(app, assets);
  versionRoutes(app, assets);
  fileRoutes(app, assets);
  artRoutes(app, compose);
  photoRoutes(app, assets);
  renderRoutes(app, assets);
  return app;
}
