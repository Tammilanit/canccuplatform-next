/**
 * The deployed commit in a dev bundle's version (#1026). A dev deploy that changes only another
 * module leaves the player build, and with it #1024's `dev-<hash>`, as it was, so no kiosk would
 * reload and show what was just deployed. The host's auto-deploy writes the commit it runs to
 * status.json in the deploy-status volume (setup/deploy, setup/README.md, Status); folded in, every
 * dev deploy is a new version, and the kiosk's own self-update reloads it under a new, uncached
 * `/screen/b/<version>/` path. The file changes after the containers do, so it is watched, not
 * read once.
 */
import { readFile } from "node:fs/promises";
import type { Logger } from "@lanstage/kit";
import type { Db } from "../db.js";
import { BundleStore, platformBundle } from "./bundles.js";
import { keepBundles } from "./store.js";

/** How often the status is read again: a kiosk then reloads within its own 10 minutes. */
export const DEPLOY_WATCH_MS = 30_000;

/** A full git object id; anything else (a failed run writes `""`) names no commit. */
const COMMIT_RE = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/** The commit the status names, shortened as hello shows it, or null for none or no file. */
async function deployedCommit(file: string): Promise<string | null> {
  try {
    const status = JSON.parse(await readFile(file, "utf8")) as { commit?: unknown } | null;
    const commit = status?.commit;
    return typeof commit === "string" && COMMIT_RE.test(commit) ? commit.slice(0, 7) : null;
  } catch {
    return null;
  }
}

export interface DeployedOptions {
  /** `LANSTAGE_VERSION`: only `dev` takes the commit; a release keeps its version. */
  version: string;
  playerDir: string;
  /** `LANSTAGE_DEPLOY_STATUS_FILE`; unset, the version is #1024's. */
  statusFile: string | undefined;
}

/**
 * Reads the bundle version this container serves now: `dev-<player hash>-<short commit>` on a dev
 * build with a status, else `platformBundle`'s. The build is hashed once, here. A status that
 * cannot be read or names no commit (a write in progress, a failed run) keeps the last commit, so
 * the version never flips back and forth and no kiosk reloads for it.
 */
export async function deployedBundle(o: DeployedOptions): Promise<() => Promise<string>> {
  const base = await platformBundle(o.version, o.playerDir);
  // A release, or a dev server without the build (`dev`), has nothing a commit could tell apart.
  const file = o.version === "dev" && base !== "dev" ? o.statusFile : undefined;
  let commit: string | null = null;
  return async () => {
    if (file === undefined) return base;
    commit = (await deployedCommit(file)) ?? commit;
    return commit === null ? base : `${base}-${commit}`;
  };
}

export interface WatchOptions {
  bundles: Pick<BundleStore, "current" | "moveTo">;
  now: () => Promise<string>;
  /** Copies the new version into the store and prunes it (`keepBundles`), as at start. */
  keep: () => Promise<void>;
  /** The version moved: every open stream here gets a whole state naming it. */
  moved: (version: string) => void;
  log?: Logger;
}

/**
 * Every DEPLOY_WATCH_MS, moves the store to the version `now` names when it differs. Every
 * container watches the same file, so each moves its own store and streams. Returns the stop.
 */
export function watchBundle(o: WatchOptions): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void (async () => {
      const next = await o.now();
      if (next === o.bundles.current) return;
      const from = o.bundles.current;
      o.bundles.moveTo(next);
      // A failed copy leaves this version served from the image only, as at start.
      await o.keep().catch((err: unknown) => {
        o.log?.warn({ err }, "keeping the player bundles failed");
      });
      o.log?.info({ from, bundle: next }, "a new deploy: the screens reload into its bundle");
      o.moved(next);
    })()
      .catch((err: unknown) => {
        o.log?.warn({ err }, "watching the deploy status failed");
      })
      .finally(() => {
        running = false;
      });
  }, DEPLOY_WATCH_MS);
  return () => {
    clearInterval(timer);
  };
}

export interface PlatformOptions extends DeployedOptions {
  db: Db;
  /** The store's directory (`bundlesDir`). */
  dir: string;
  log: Logger;
}

/**
 * At start: the store at the version deployed now, copied in and pruned, and `watch`, which
 * follows the deploys from then on and gives every open stream of `hub` a whole state after each.
 */
export async function platformBundles(
  o: PlatformOptions,
): Promise<{ bundles: BundleStore; watch: (hub: { replaceAll(): void }) => () => void }> {
  const now = await deployedBundle(o);
  const bundles = new BundleStore({ dir: o.dir, current: await now(), playerDir: o.playerDir });
  const keep = () => keepBundles({ db: o.db, store: bundles });
  // A failed copy leaves this version served from the image only; pins can still name it.
  await keep().catch((err: unknown) => {
    o.log.warn({ err }, "keeping the player bundles failed");
  });
  const watch = (hub: { replaceAll(): void }) =>
    watchBundle({
      bundles,
      now,
      keep,
      log: o.log,
      moved: () => {
        hub.replaceAll();
      },
    });
  return { bundles, watch };
}
