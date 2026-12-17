// @vitest-environment happy-dom
/**
 * A kiosk reloads itself into the bundle its state names (contracts/screen.md, Offline, theming
 * and the pinned bundle): at a quiet moment, never during a claim, at most 10 minutes late, once
 * per version per page load, and never into a bundle it cannot fetch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BundleUpdate,
  LATEST_MS,
  PROBE_EVERY_MS,
  RETRY_AFTER_MS,
  TRIED_KEY,
} from "../src/bundle-update.js";
import type { Memory, UpdateHost } from "../src/bundle-update.js";
import type { ClaimState } from "../src/claims.js";
import { Player } from "../src/player.js";
import type { Region, ScreenState } from "../src/state.js";
import { FakeApi, fakeNav, json, screenState } from "./fake.js";

// A whole 20 s: a rotation of two 10 s turns changes turn at T0 + 10 s.
const T0 = Date.parse("2026-01-01T18:40:00Z");
const NEW = "2.0.0";
const PROBE = `HEAD /screen/b/${NEW}/player.js`;
const iso = (ms: number): string => new Date(ms).toISOString();

function region(over: Partial<Region> = {}): Region {
  return {
    id: "main",
    role: "hero",
    area: { column: 1, row: 1, columns: 12, rows: 12 },
    layer: 0,
    rotation: "sequence",
    order: [],
    cycle_started_at: "2026-01-01T00:00:00Z",
    idle: "logo",
    idle_view: null,
    widgets: [],
    claim: null,
    ...over,
  };
}

const rotating = (): Region =>
  region({
    order: [0, 1],
    widgets: [
      { widget: "clock", dwell_seconds: 10, view: {} },
      { widget: "clock", dwell_seconds: 10, view: {} },
    ] as Region["widgets"],
  });

function claim(over: Partial<ClaimState> = {}): ClaimState {
  return {
    override_id: "ov_1",
    hidden: false,
    role: "overlay",
    rank: 1,
    template: "announcement",
    content: { title: "Doors open" },
    steps: null,
    sound: null,
    on_end: "resume",
    starts_at: iso(T0 - 1000),
    ends_at: iso(T0 + 30_000),
    expires_at: null,
    ...over,
  };
}

function memory(): Memory & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

interface Rig {
  api: FakeApi;
  /** How far the device's clock was set back: the time since start goes on regardless. */
  jumped: { back: number };
  reloads: () => number;
  state: { current: ScreenState | null };
  offline: { current: boolean };
  update: BundleUpdate;
}

/** `before` runs ahead of the first check, which `start` makes at once. */
function rig(
  state: ScreenState | null,
  mem: Memory | null = memory(),
  before?: (r: Rig) => void,
): Rig {
  const api = new FakeApi().on(PROBE, () => new Response(null, { status: 200 }));
  let reloads = 0;
  const box = { current: state };
  const offline = { current: false };
  const jumped = { back: 0 };
  const host: UpdateHost = {
    loaded: "1.0.0",
    fetch: api.fetch,
    state: () => box.current,
    offline: () => offline.current,
    serverNow: Date.now,
    now: Date.now,
    elapsed: () => Date.now() + jumped.back,
    memory: mem,
    reload: () => {
      reloads += 1;
    },
  };
  const r = { api, jumped, reloads: () => reloads, state: box, offline, update: new BundleUpdate(host) }; // prettier-ignore
  before?.(r);
  r.update.start();
  return r;
}

const newer = (over: Partial<ScreenState> = {}): ScreenState =>
  screenState({ bundle: { version: NEW }, ...over });

describe("a screen's own update to a new bundle", () => {
  let current: Rig | null = null;
  const make = (...args: Parameters<typeof rig>): Rig => {
    current = rig(...args);
    return current;
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
  });
  afterEach(() => {
    current?.update.stop();
    current = null;
    vi.useRealTimers();
  });

  it("reloads at once while nothing is claimed and nothing rotates", async () => {
    const mem = memory();
    const r = make(newer(), mem);
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.api.calls).toContain(PROBE);
    expect(r.reloads()).toBe(1);
    // Kept across the reload, for the loop guard of the page that comes back.
    expect(JSON.parse(mem.items.get(TRIED_KEY) ?? "null")).toEqual({ version: NEW, at: T0 });
  });

  it("never reloads for the version it runs already", async () => {
    const r = make(screenState({ bundle: { version: "1.0.0" } }));
    await vi.advanceTimersByTimeAsync(LATEST_MS * 2);
    expect(r.reloads()).toBe(0);
    expect(r.api.calls).toEqual([]);
  });

  it("waits for a claim to end, and reloads once it has", async () => {
    const r = make(
      newer({ regions: [region({ id: "_overlay", role: "overlay", claim: claim() })] }),
    );
    await vi.advanceTimersByTimeAsync(29_000);
    expect(r.reloads()).toBe(0);
    expect(r.api.calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.reloads()).toBe(1);
  });

  it("waits through a story's steps and a takeover", async () => {
    const steps = [
      { template: "sting", content: {}, duration_ms: 5000 },
      { template: "announcement", content: {}, duration_ms: 15_000 },
    ];
    const full = claim({ override_id: "ov_2", role: "full", steps, ends_at: iso(T0 + 19_000) });
    const r = make(newer({ regions: [region({ id: "_full", role: "full", claim: full })] }));
    await vi.advanceTimersByTimeAsync(18_000);
    expect(r.reloads()).toBe(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.reloads()).toBe(1);
  });

  it("waits for the rotation's turn to change", async () => {
    vi.setSystemTime(T0 + 3000);
    const r = make(newer({ regions: [rotating()] }));
    await vi.advanceTimersByTimeAsync(6000);
    expect(r.reloads()).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.reloads()).toBe(1);
  });

  it("reloads after 10 minutes even when no quiet moment comes", async () => {
    const endless = claim({ ends_at: null });
    const r = make(
      newer({ regions: [region({ id: "_overlay", role: "overlay", claim: endless })] }),
    );
    await vi.advanceTimersByTimeAsync(LATEST_MS - 1000);
    expect(r.reloads()).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.reloads()).toBe(1);
  });

  it("reloads once per version, and then for a newer one", async () => {
    const r = make(newer());
    await vi.advanceTimersByTimeAsync(LATEST_MS * 3);
    expect(r.reloads()).toBe(1);
    r.api.on("HEAD /screen/b/3.0.0/player.js", () => new Response(null, { status: 200 }));
    r.state.current = screenState({ bundle: { version: "3.0.0" } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.reloads()).toBe(2);
  });

  it("does not try a version again for 10 minutes when the page came back on the old bundle", async () => {
    const mem = memory();
    mem.setItem(TRIED_KEY, JSON.stringify({ version: NEW, at: T0 - 60_000 }));
    const r = make(newer(), mem);
    await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS - 60_000 - 1000);
    expect(r.reloads()).toBe(0);
    expect(r.api.calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.reloads()).toBe(1);
  });

  it("does not hold back another version than the one it tried", async () => {
    const mem = memory();
    mem.setItem(TRIED_KEY, JSON.stringify({ version: "1.5.0", at: T0 - 60_000 }));
    const r = make(newer(), mem);
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.reloads()).toBe(1);
  });

  it("works without a memory, and with one that refuses", async () => {
    const refusing: Memory = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    const r = make(newer(), refusing);
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.reloads()).toBe(1);
  });

  it("never reloads while offline", async () => {
    const r = make(newer(), memory(), (rr) => {
      rr.offline.current = true;
    });
    await vi.advanceTimersByTimeAsync(LATEST_MS * 2);
    expect(r.reloads()).toBe(0);
    expect(r.api.calls).toEqual([]);
    r.offline.current = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.reloads()).toBe(1);
  });

  // #1119: the probe is out for a moment, and a Moment may go on air in it.
  it("waits for a claim that began while the probe was out, and reloads once it ends", async () => {
    let answer: (response: Response) => void = () => undefined;
    const r = make(newer(), memory(), (rr) => {
      rr.api.on(PROBE, () => new Promise<Response>((resolve) => (answer = resolve)));
    });
    const moment = claim({ starts_at: iso(T0 + 500), ends_at: iso(T0 + 30_000) });
    r.state.current = newer({
      regions: [region({ id: "_overlay", role: "overlay", claim: moment })],
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.api.calls.filter((c) => c === PROBE)).toHaveLength(1);
    r.api.on(PROBE, () => new Response(null, { status: 200 }));
    answer(new Response(null, { status: 200 }));
    await vi.advanceTimersByTimeAsync(28_000);
    expect(r.reloads()).toBe(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.reloads()).toBe(1);
  });

  const offlineFor15Minutes = async (r: Rig, moment: ClaimState): Promise<void> => {
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    r.state.current = newer({
      regions: [region({ id: "_overlay", role: "overlay", claim: moment })],
    });
    r.offline.current = false;
  };

  it("back online after 15 minutes during a claim, waits for the claim to end", async () => {
    const r = make(newer(), memory(), (rr) => {
      rr.offline.current = true;
    });
    const back = T0 + 15 * 60_000;
    await offlineFor15Minutes(
      r,
      claim({ starts_at: iso(back - 1000), ends_at: iso(back + 60_000) }),
    );
    await vi.advanceTimersByTimeAsync(59_000);
    expect(r.reloads()).toBe(0);
    expect(r.api.calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.reloads()).toBe(1);
  });

  it("counts the 10 minutes without a quiet moment only while online", async () => {
    const r = make(newer(), memory(), (rr) => {
      rr.offline.current = true;
    });
    await offlineFor15Minutes(r, claim({ starts_at: iso(T0), ends_at: null }));
    await vi.advanceTimersByTimeAsync(LATEST_MS - 1000);
    expect(r.reloads()).toBe(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.reloads()).toBe(1);
  });

  it("never reloads into a bundle it cannot fetch, and asks again a minute later", async () => {
    const r = make(newer(), memory(), (rr) => {
      rr.api.on(PROBE, () => new Response(null, { status: 404 }));
    });
    await vi.advanceTimersByTimeAsync(PROBE_EVERY_MS - 1000);
    expect(r.reloads()).toBe(0);
    expect(r.api.calls.filter((c) => c === PROBE)).toHaveLength(1);
    r.api.on(PROBE, () => new Response(null, { status: 200 }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.api.calls.filter((c) => c === PROBE)).toHaveLength(2);
    expect(r.reloads()).toBe(1);
  });

  it("asks again a minute later though the device's clock was set back meanwhile (#1257)", async () => {
    const r = make(newer(), memory(), (rr) => {
      rr.api.on(PROBE, () => new Response(null, { status: 404 }));
    });
    await vi.advanceTimersByTimeAsync(1000);
    const HOUR = 3600_000;
    vi.setSystemTime(Date.now() - HOUR);
    r.jumped.back += HOUR;
    r.api.on(PROBE, () => new Response(null, { status: 200 }));
    await vi.advanceTimersByTimeAsync(PROBE_EVERY_MS);
    expect(r.api.calls.filter((c) => c === PROBE)).toHaveLength(2);
    expect(r.reloads()).toBe(1);
  });

  it("plays no state: nothing to compare, no reload", async () => {
    const r = make(null);
    await vi.advanceTimersByTimeAsync(LATEST_MS * 2);
    expect(r.reloads()).toBe(0);
  });
});

describe("the kiosk player and its update", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reloads when a pushed state names a new bundle", async () => {
    document.body.replaceChildren();
    const api = new FakeApi()
      .on("GET /api/screen/device/state", () => json(200, screenState()))
      .on(PROBE, () => new Response(null, { status: 200 }));
    const nav = fakeNav();
    const player = new Player({ fetch: api.fetch, nav, root: document.body, bundle: "1.0.0" });
    const update = new BundleUpdate({
      loaded: "1.0.0",
      fetch: api.fetch,
      state: () => (player.live.running ? player.state : null),
      offline: () => player.live.offline,
      serverNow: () => player.live.heartbeat.serverNow(),
      now: Date.now,
      elapsed: Date.now,
      memory: null,
      reload: () => {
        nav.reload();
      },
    });
    update.start();
    await player.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(nav.reloads).toBe(0);
    api.send("state", screenState({ state_version: 4, bundle: { version: NEW } }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(nav.reloads).toBe(1);
    update.stop();
    player.live.stop();
  });
});
