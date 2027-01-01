// The deployed commit in a dev bundle's version (#1026): a dev deploy that changes only another
// module leaves the player build as it was, so the version a kiosk compares (contracts/screen.md,
// The screen updates itself) also names the commit the host's auto-deploy wrote (setup/deploy,
// status.json), and the screen service follows that file without a restart.
import type { AddressInfo } from "node:net";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BundleStore, isBundleVersion, platformBundle } from "../src/pins/bundles.js";
import { DEPLOY_WATCH_MS, deployedBundle, watchBundle } from "../src/pins/deployed.js";
import { BundleUpdate } from "../player/src/bundle-update.js";
import { FakeApi, screenState } from "../player/test/fake.js";
import { DATABASE_URL, call, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";
import { pushClient } from "./sse.js";

const COMMIT_A = "0123456789abcdef0123456789abcdef01234567";
const COMMIT_B = "fedcba9876543210fedcba9876543210fedcba98";

let root: string;
let n = 0;

async function build(js = "/* player */\n"): Promise<string> {
  const dir = join(root, `build-${(n += 1)}`);
  await mkdir(dir);
  await writeFile(join(dir, "player.js"), js);
  await writeFile(join(dir, "player.css"), "body {}\n");
  for (const font of ["dinish-700-italic.woff2", "dinish-800-italic.woff2"])
    await writeFile(join(dir, font), "wOF2");
  await writeFile(join(dir, "sw.js"), "self;\n");
  return dir;
}

/** What setup/deploy writes, in one step as its `put` does. */
async function status(file: string, commit: string, result = "ok"): Promise<void> {
  const body = { time: "2026-12-08T20:00:00Z", commit, result, error: "", failures: 0 };
  await writeFile(file, `${JSON.stringify({ ...body, failing_since: "" })}\n`);
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "lanstage-screen-deployed-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the dev bundle version", () => {
  it("names the player build and the deployed commit", async () => {
    const dir = await build();
    const file = join(root, `status-${(n += 1)}.json`);
    await status(file, COMMIT_A);
    const now = await deployedBundle({ version: "dev", playerDir: dir, statusFile: file });
    const version = await now();
    expect(version).toBe(`${await platformBundle("dev", dir)}-0123456`);
    expect(version).toMatch(/^dev-[0-9a-f]{12}-[0-9a-f]{7}$/);
    expect(isBundleVersion(version)).toBe(true);
  });

  it("moves with a deploy that leaves the player build as it was", async () => {
    const file = join(root, `status-${(n += 1)}.json`);
    await status(file, COMMIT_A);
    const now = await deployedBundle({
      version: "dev",
      playerDir: await build(),
      statusFile: file,
    });
    const before = await now();
    await status(file, COMMIT_B);
    const after = await now();
    expect(after).not.toBe(before);
    expect(after.endsWith("-fedcba9")).toBe(true);
  });

  it("keeps the last commit while the status cannot be read or names none", async () => {
    const file = join(root, `status-${(n += 1)}.json`);
    await status(file, COMMIT_A);
    const now = await deployedBundle({
      version: "dev",
      playerDir: await build(),
      statusFile: file,
    });
    const before = await now();
    await writeFile(file, "{not json");
    expect(await now()).toBe(before);
    await status(file, "", "failed");
    expect(await now()).toBe(before);
    await status(file, "../../etc");
    expect(await now()).toBe(before);
  });

  it("is the build's own version without a status file (#1024)", async () => {
    const dir = await build();
    const own = await platformBundle("dev", dir);
    const none = await deployedBundle({ version: "dev", playerDir: dir, statusFile: undefined });
    expect(await none()).toBe(own);
    const missing = join(root, "no-such-status.json");
    const absent = await deployedBundle({ version: "dev", playerDir: dir, statusFile: missing });
    expect(await absent()).toBe(own);
  });

  it("is the release itself on a release, whatever the status says", async () => {
    const file = join(root, `status-${(n += 1)}.json`);
    await status(file, COMMIT_A);
    const now = await deployedBundle({
      version: "1.4.0",
      playerDir: await build(),
      statusFile: file,
    });
    expect(await now()).toBe("1.4.0");
  });
});

describe("the bundle store moved to a new version", () => {
  it("serves the same build under the new path, and the old version from its kept copy", async () => {
    const dir = await build("/* the build */\n");
    const kept = join(root, `bundles-${(n += 1)}`);
    const store = new BundleStore({ dir: kept, current: "dev-aaa-0123456", playerDir: dir });
    await store.install();
    store.moveTo("dev-aaa-fedcba9");
    expect(store.current).toBe("dev-aaa-fedcba9");
    expect((await store.read("dev-aaa-fedcba9", "player.js")).toString()).toBe("/* the build */\n");
    expect((await store.read("dev-aaa-0123456", "player.js")).toString()).toBe("/* the build */\n");
    expect((await store.available())[0]).toBe("dev-aaa-fedcba9");
  });
});

describe("the deploy watch", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("moves the store and tells the streams when the deployed version changes, and only then", async () => {
    const store = new BundleStore({
      dir: join(root, `bundles-${(n += 1)}`),
      current: "dev-aaa-0123456",
      playerDir: await build(),
    });
    vi.useFakeTimers({ now: Date.parse("2026-12-08T20:00:00Z") });
    let deployed = "dev-aaa-0123456";
    const moved: string[] = [];
    let kept = 0;
    const stop = watchBundle({
      bundles: store,
      now: () => Promise.resolve(deployed),
      keep: () => {
        kept += 1;
        return Promise.resolve();
      },
      moved: (version) => {
        moved.push(version);
      },
    });
    try {
      await vi.advanceTimersByTimeAsync(DEPLOY_WATCH_MS);
      expect(moved).toEqual([]);
      expect(store.current).toBe("dev-aaa-0123456");
      deployed = "dev-aaa-fedcba9";
      await vi.advanceTimersByTimeAsync(DEPLOY_WATCH_MS);
      expect(store.current).toBe("dev-aaa-fedcba9");
      expect(moved).toEqual(["dev-aaa-fedcba9"]);
      expect(kept).toBe(1);
      await vi.advanceTimersByTimeAsync(DEPLOY_WATCH_MS * 2);
      expect(moved).toHaveLength(1);
    } finally {
      stop();
    }
  });

  it("reloads a kiosk on the older commit into the newer one", async () => {
    const dir = await build();
    const file = join(root, `status-${(n += 1)}.json`);
    await status(file, COMMIT_A);
    const now = await deployedBundle({ version: "dev", playerDir: dir, statusFile: file });
    const loaded = await now();
    await status(file, COMMIT_B);
    const deployed = await now();
    const store = new BundleStore({
      dir: join(root, `bundles-${(n += 1)}`),
      current: deployed,
      playerDir: dir,
    });
    expect(deployed).not.toBe(loaded);
    // The same build: the store serves it under the new version.
    expect((await store.read(deployed, "player.js")).toString()).toBe("/* player */\n");
    vi.useFakeTimers({ now: Date.parse("2026-12-08T20:00:00Z") });
    const api = new FakeApi().on(
      `HEAD /screen/b/${deployed}/player.js`,
      () => new Response(null, { status: 200 }),
    );
    let reloads = 0;
    const update = new BundleUpdate({
      loaded,
      fetch: api.fetch,
      state: () => screenState({ bundle: { version: deployed } }),
      offline: () => false,
      serverNow: Date.now,
      now: Date.now,
      elapsed: Date.now,
      memory: null,
      reload: () => {
        reloads += 1;
      },
    });
    update.start();
    try {
      await vi.advanceTimersByTimeAsync(1000);
      expect(reloads).toBe(1);
    } finally {
      update.stop();
    }
  });
});

describe.skipIf(!DATABASE_URL)("a paired kiosk after a dev deploy", () => {
  let h: Harness;
  let client: ReturnType<typeof pushClient>;

  beforeAll(async () => {
    h = await harness();
    await h.app.listen({ host: "127.0.0.1", port: 0 });
    client = pushClient(h, (h.app.server.address() as AddressInfo).port);
  });
  afterAll(async () => {
    await h.close();
  });

  it("gets a whole state naming the new version on its open stream, and can load it", async () => {
    const { token } = await client.screen();
    const sse = client.open(token);
    const first = await sse.next("state");
    expect(first.data.bundle).toEqual({ version: "test" });
    h.bundles.moveTo("test-fedcba9");
    h.app.pushHub.replaceAll();
    const next = await sse.next("state");
    expect(next.data.bundle).toEqual({ version: "test-fedcba9" });
    sse.close();
    const polled = await call(h, "GET", "/api/screen/device/state", {
      cookies: { lanstage_device: token },
    });
    expect(polled.json<{ bundle: unknown }>().bundle).toEqual({ version: "test-fedcba9" });
    const page = await call(h, "GET", "/screen/", { host: "alpha.test" });
    expect(page.body).toContain('data-bundle="test-fedcba9"');
    const file = await call(h, "GET", "/screen/b/test-fedcba9/player.js", { host: "alpha.test" });
    expect(file.statusCode).toBe(200);
    expect(file.headers["cache-control"]).toContain("immutable");
  });

  it("gets a whole state, not a resume, when it reconnects after the version moved", async () => {
    const { token } = await client.screen();
    const sse = client.open(token);
    const first = await sse.next("state");
    const lastId = first.id;
    sse.close();
    h.bundles.moveTo("test-0000abc");
    const again = client.open(token, lastId);
    const state = await again.next("state");
    expect(state.data.bundle).toEqual({ version: "test-0000abc" });
    again.close();
  });
});
