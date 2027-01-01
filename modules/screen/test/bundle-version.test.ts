// The platform's bundle version on a dev server (#1024): every deploy there runs LANSTAGE_VERSION
// `dev`, so the version a kiosk compares (contracts/screen.md, The screen updates itself) comes
// from the build instead, or a dev server's screens would never reload into a new player.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BundleStore, isBundleVersion, platformBundle } from "../src/pins/bundles.js";
import { BundleUpdate } from "../player/src/bundle-update.js";
import { FakeApi, screenState } from "../player/test/fake.js";

let root: string;
let n = 0;

/** A player build: what `npm run build` puts in dist/player/. */
async function build(js: string, css = "body {}\n", sw = "self;\n"): Promise<string> {
  const dir = join(root, `build-${(n += 1)}`);
  await mkdir(dir);
  await writeFile(join(dir, "player.js"), js);
  await writeFile(join(dir, "player.css"), css);
  for (const font of ["dinish-700-italic.woff2", "dinish-800-italic.woff2"]) await writeFile(join(dir, font), "wOF2"); // prettier-ignore
  await writeFile(join(dir, "sw.js"), sw);
  return dir;
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "lanstage-screen-bundle-version-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the platform's bundle version", () => {
  it("is a new one for each dev build of the player, and the same for the same build", async () => {
    const older = await build("/* commit a */\n");
    const newer = await build("/* commit b */\n");
    const a = await platformBundle("dev", older);
    const b = await platformBundle("dev", newer);
    expect(a).toMatch(/^dev-[0-9a-f]{12}$/);
    expect(b).toMatch(/^dev-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
    expect(isBundleVersion(a)).toBe(true);
    // Every container of one image names the same version, and a restart keeps it.
    expect(await platformBundle("dev", await build("/* commit a */\n"))).toBe(a);
  });

  it("changes with the stylesheet and the service worker too", async () => {
    const base = await platformBundle("dev", await build("x\n"));
    expect(await platformBundle("dev", await build("x\n", "p {}\n"))).not.toBe(base);
    expect(await platformBundle("dev", await build("x\n", "body {}\n", "sw2;\n"))).not.toBe(base);
  });

  it("is the release itself on a release", async () => {
    expect(await platformBundle("1.4.0", await build("x\n"))).toBe("1.4.0");
  });

  it("stays dev on a dev server without the player build", async () => {
    expect(await platformBundle("dev", join(root, "no-build"))).toBe("dev");
  });

  it("is what the store installs and serves under /screen/b/<version>/", async () => {
    const dir = await build("/* commit c */\n");
    const version = await platformBundle("dev", dir);
    const kept = join(root, "bundles");
    const store = new BundleStore({ dir: kept, current: version, playerDir: dir });
    await store.install();
    expect(await readFile(join(kept, version, "player.js"), "utf8")).toBe("/* commit c */\n");
    expect((await store.read(version, "player.js")).toString()).toBe("/* commit c */\n");
    expect(await store.available()).toContain(version);
  });
});

describe("a kiosk on the older dev build", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reloads itself into the newer one", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T18:40:00Z") });
    const loaded = await platformBundle("dev", await build("/* deploy 1 */\n"));
    const deployed = await platformBundle("dev", await build("/* deploy 2 */\n"));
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
