// @vitest-environment happy-dom
/**
 * A cold boot without the uplink draws the last state (contracts/screen.md, Offline; brief E11),
 * marked offline since the page last heard from the server; an answer about the device still
 * wins over it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OFFLINE_AFTER_MS, Player } from "../src/player.js";
import { OfflineStore, SAVE_DELAY_MS } from "../src/offline.js";
import { FakeApi, FakeCaches, fakeNav, json, problem, screenState } from "./fake.js";

const T0 = Date.parse("2026-01-01T18:40:00Z");

function worker() {
  const posted: unknown[] = [];
  const register = vi.fn(() => Promise.resolve({}));
  const listeners: (() => void)[] = [];
  const container = {
    controller: { postMessage: (m: unknown) => posted.push(m) } as unknown as ServiceWorker | null,
    register,
    addEventListener: (_type: string, fn: () => void) => listeners.push(fn),
  };
  return {
    posted,
    listeners,
    register,
    container: container as unknown as ServiceWorkerContainer & typeof container,
  };
}

function store(caches = new FakeCaches(), w = worker()) {
  return new OfflineStore({
    caches: caches as unknown as CacheStorage,
    worker: w.container,
    origin: "https://alpha.test",
    now: Date.now,
  });
}

const shown = (): string | undefined =>
  document.body.querySelector(".lanstage-layout") === null
    ? document.body.querySelector<HTMLElement>(".lanstage-frame")?.dataset.frame
    : "playing";

describe("the offline store", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the last of a burst of states, and names its files to the worker", async () => {
    const w = worker();
    const s = store(new FakeCaches(), w);
    s.register("1.2.3");
    expect(w.register).toHaveBeenCalledWith("/screen/sw.js?v=1.2.3", {
      scope: "/screen/",
    });
    s.save(screenState({ state_version: 1 }));
    const logo = "/theming/a/logo.png";
    const theme = { ...screenState().theme, logo_url: logo };
    s.save(screenState({ state_version: 2, theme }));
    expect(await s.load()).toBeNull();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    const saved = await s.load();
    expect(saved?.state.state_version).toBe(2);
    expect(saved?.seenAt).toBe(T0 + SAVE_DELAY_MS);
    expect(w.posted).toEqual([{ type: "lanstage-screen-files", files: [logo] }]);
    // A new state that names the same files costs the worker no pass.
    s.save(screenState({ state_version: 3, theme }));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(w.posted).toHaveLength(1);
    // A worker that takes control later learns the files then.
    for (const fn of w.listeners) fn();
    expect(w.posted).toHaveLength(2);
  });

  it("does nothing outside a secure context, where browsers offer no cache or worker", async () => {
    const s = new OfflineStore({ caches: undefined, worker: undefined, origin: "", now: Date.now });
    s.register("1");
    s.save(screenState());
    s.seen();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(await s.load()).toBeNull();
  });
});

describe("a cold boot", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function boot(api: FakeApi, caches: FakeCaches) {
    const player = new Player({
      fetch: api.fetch,
      nav: fakeNav(),
      root: document.body,
      bundle: "1.0.0",
      offline: store(caches),
    });
    await player.start();
    return player;
  }

  async function keptState(caches: FakeCaches, kept = screenState()): Promise<void> {
    // A first boot with the server up keeps its state; the stream then dies with the uplink.
    const up = new FakeApi().on("GET /api/screen/device/state", () => json(200, kept));
    const first = await boot(up, caches);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    first.live.stop();
    vi.setSystemTime(T0 + 3 * 3600_000);
  }

  for (const [why, answer] of [
    ["no network", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a server that fails", () => problem(502, "bad_gateway")],
  ] as const) {
    it(`draws the last state with ${why}, offline since it last heard from the server`, async () => {
      const caches = new FakeCaches();
      await keptState(caches);
      const api = new FakeApi().on("GET /api/screen/device/state", answer);
      api.streamAnswer = () => Promise.reject(new TypeError("offline"));
      const player = await boot(api, caches);
      expect(shown()).toBe("playing");
      expect(player.state?.zone?.key).toBe("main");
      await vi.advanceTimersByTimeAsync(OFFLINE_AFTER_MS);
      expect(document.body.classList.contains("lanstage-is-offline")).toBe(true);
      expect(document.querySelector(".lanstage-offline-marker")?.textContent).toBe(
        "offline since 18:40",
      );
      player.live.stop();
    });
  }

  it("dims the kept widgets the server keeps once it marks itself offline, not the clock", async () => {
    const regionOf = (id: string, widget: string, view: Record<string, unknown>) => ({
      id,
      role: id,
      area: { column: 1, row: 1, columns: 12, rows: 1 },
      layer: 0,
      rotation: "sequence",
      order: [0],
      cycle_started_at: new Date(T0).toISOString(),
      idle: "logo",
      idle_view: null,
      widgets: [
        {
          widget,
          template: null,
          dwell_seconds: 600,
          view: { qr: null, stale: false, empty: false, ...view },
        },
      ],
      claim: null,
    });
    const caches = new FakeCaches();
    await keptState(
      caches,
      screenState({
        layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
        regions: [
          regionOf("header", "clock", { iso: "", time: "18:40", date: "" }),
          regionOf("ticker", "ticker", { text: "Doors open" }),
        ],
        display: { motion: "none", drift: false },
      }),
    );
    const api = new FakeApi().on("GET /api/screen/device/state", () =>
      Promise.reject(new TypeError("Failed to fetch")),
    );
    api.streamAnswer = () => Promise.reject(new TypeError("offline"));
    const player = await boot(api, caches);
    const stale = (id: string) =>
      document
        .querySelector(`.lanstage-region--${id} > .lanstage-widget`)
        ?.classList.contains("lanstage-is-stale");
    expect(stale("ticker")).toBe(false);
    await vi.advanceTimersByTimeAsync(OFFLINE_AFTER_MS + 1000);
    expect(stale("ticker")).toBe(true);
    expect(stale("header")).toBe(false);
    player.live.stop();
  });

  it("follows an answer about the device rather than the old state", async () => {
    const caches = new FakeCaches();
    await keptState(caches);
    const api = new FakeApi()
      .on("GET /api/screen/device/state", () => problem(401, "device_unknown"))
      .on("GET /api/tenants/current", () => json(200, { name: "Demo Event" }))
      .on("POST /api/screen/pairing", () =>
        json(201, { pairing_id: "pr_1", code: "AAAABBBB", expires_at: "" }),
      );
    await boot(api, caches);
    await vi.advanceTimersByTimeAsync(0);
    expect(shown()).toBe("pairing");
  });

  for (const [why, refusal] of [
    ["revoked", () => problem(401, "device_unknown")],
    ["refused by the venue", () => problem(403, "venue_ip_refused")],
    ["moved", () => problem(409, "device_moved")],
    ["archived", () => problem(409, "event_archived")],
  ] as const) {
    it(`forgets the kept state once ${why}, so a later boot without the server cannot replay it`, async () => {
      const caches = new FakeCaches();
      await keptState(caches);
      const told = new FakeApi()
        .on("GET /api/screen/device/state", refusal)
        .on("GET /api/tenants/current", () => json(200, { name: "Demo Event" }))
        .on("POST /api/screen/pairing", () =>
          json(201, { pairing_id: "pr_1", code: "AAAABBBB", expires_at: "" }),
        );
      const second = await boot(told, caches);
      await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
      second.live.stop();
      const down = new FakeApi().on("GET /api/screen/device/state", () =>
        Promise.reject(new TypeError("Failed to fetch")),
      );
      await boot(down, caches);
      expect(shown()).toBe("unknown");
    });
  }

  it("with nothing kept, says it is connecting, as before", async () => {
    const api = new FakeApi().on("GET /api/screen/device/state", () =>
      Promise.reject(new TypeError("Failed to fetch")),
    );
    await boot(api, new FakeCaches());
    expect(shown()).toBe("unknown");
  });
});

describe("a preview on a screen (#444)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
    document.body.replaceChildren();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const boot = async (state: ReturnType<typeof screenState>, caches: FakeCaches) => {
    const api = new FakeApi().on("GET /api/screen/device/state", () => json(200, state));
    const player = new Player({
      fetch: api.fetch,
      nav: fakeNav(),
      root: document.body,
      bundle: "1.0.0",
      offline: store(caches),
    });
    await player.start();
    return player;
  };

  it("draws its mark last on the page, with the preview time, and never keeps its state", async () => {
    const caches = new FakeCaches();
    const preview = { until: null, at: "2026-01-02T19:30:00Z", theme: true };
    const player = await boot(screenState({ preview }), caches);
    const mark = document.body.lastElementChild;
    expect(mark?.className).toBe("lanstage-preview-mark");
    expect(mark?.textContent).toBe("Preview · Fri 19:30");
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    // A reboot without the server must show the live zone, never a draft someone previewed.
    expect(await store(caches).load()).toBeNull();
    player.live.stop();
  });

  it("takes the mark off when the preview ends", async () => {
    const player = await boot(
      screenState({ preview: { until: null, at: null, theme: false } }),
      new FakeCaches(),
    );
    expect(document.querySelector(".lanstage-preview-mark")?.textContent).toBe("Preview");
    player.settle({ status: 200, body: screenState({ preview: null }) } as Parameters<
      typeof player.settle
    >[0]);
    expect(document.querySelector(".lanstage-preview-mark")).toBeNull();
    player.live.stop();
  });

  it("puts no mark on the archived frame while a preview still runs", async () => {
    const preview = { until: null, at: null, theme: false };
    const player = await boot(screenState({ preview }), new FakeCaches());
    expect(document.querySelector(".lanstage-preview-mark")).not.toBeNull();
    const tenant = { id: "alpha", name: "Demo Event", time_zone: "UTC", status: "archived" };
    player.settle({ status: 200, body: screenState({ preview, tenant }) } as Parameters<
      typeof player.settle
    >[0]);
    expect(document.querySelector(".lanstage-preview-mark")).toBeNull();
    player.live.stop();
  });
});
