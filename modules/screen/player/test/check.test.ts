// @vitest-environment happy-dom
/** The kiosk check page (plan #109, S14): each row says what is wrong and what fixes it. */
import { describe, expect, it, vi } from "vitest";
import { CALL_TIMEOUT_MS, NO_ANSWER } from "../src/api.js";
import { CheckPage, checkRows, measure } from "../src/check.js";
import type { CheckInput } from "../src/check.js";
import { FakeApi, json, problem, screenState } from "./fake.js";

const good: CheckInput = {
  viewport: { width: 1920, height: 1080, dpr: 1 },
  offsetMs: 120,
  device: { status: 200, code: null, body: screenState() },
  audio: { withoutTap: true, now: true },
  offline: { available: true, active: true },
  bundle: "1.2.3",
};

const row = (input: Partial<CheckInput>, name: string) =>
  checkRows({ ...good, ...input }).find((r) => r.name === name);

describe("the kiosk check", () => {
  it("passes a well set up kiosk", () => {
    expect(checkRows(good).every((r) => r.ok)).toBe(true);
    expect(row({}, "Device")?.value).toBe("paired as Hall left, zone Main hall");
  });

  it("takes a 4K panel at 2× and a portrait screen as 1080p or more, and flags less", () => {
    expect(row({ viewport: { width: 1920, height: 1080, dpr: 2 } }, "Screen")?.ok).toBe(true);
    expect(row({ viewport: { width: 1080, height: 1920, dpr: 1 } }, "Screen")?.value).toContain(
      "portrait",
    );
    const small = row({ viewport: { width: 1366, height: 768, dpr: 1 } }, "Screen");
    expect(small?.ok).toBe(false);
    expect(small?.value).toContain("below 1080p");
  });

  it("flags a clock more than 2 s off, and names NTP", () => {
    expect(row({ offsetMs: -1900 }, "Clock")?.ok).toBe(true);
    const off = row({ offsetMs: 2500 }, "Clock");
    expect(off?.ok).toBe(false);
    expect(off?.value).toBe(
      "+2.5 s against the server: turn on network time (NTP) on this computer",
    );
    expect(row({ offsetMs: null }, "Clock")?.ok).toBe(false);
  });

  it("says what to set while sound needs a tap, without the browser's flag (#1699)", async () => {
    const blocked = row({ audio: { withoutTap: false, now: false } }, "Sound");
    expect(blocked?.value).toBe(
      "plays only after a tap: set the kiosk's browser to play sound without a tap",
    );
    const tapped = row({ audio: { withoutTap: false, now: true } }, "Sound");
    expect(tapped?.ok).toBe(false);
    expect(tapped?.value).toBe(
      "plays until the next reload only: set the kiosk's browser to play sound without a tap",
    );
    expect(row({}, "Sound")?.value).toBe("plays without a tap");
  });

  it("says why the device does not play", () => {
    const answer = (status: number) => ({ ...NO_ANSWER, status });
    expect(row({ device: answer(401) }, "Device")?.value).toBe(
      "not paired: open the kiosk's start address again to pair it",
    );
    expect(row({ device: answer(403) }, "Device")?.value).toBe(
      "not at the venue: connect it to the venue's network, or ask an organiser to let screens play from anywhere",
    );
    expect(row({ device: answer(409) }, "Device")?.value).toBe(
      "moved, or its event has ended: open the kiosk's start address again to follow it",
    );
    expect(row({ device: NO_ANSWER }, "Device")?.value).toBe("the server did not answer");
    const unassigned = { status: 200, code: null, body: screenState({ zone: null }) };
    expect(row({ device: unassigned }, "Device")?.ok).toBe(false);
    expect(row({ offline: { available: false, active: false } }, "Offline")?.value).toBe(
      "off: open the screen with its https address",
    );
    expect(row({ offline: { available: true, active: false } }, "Offline")?.value).toBe(
      "starts once this kiosk has shown its screen",
    );
  });

  // The crew reads results and what to do (#1699): no path, browser flag, file or version.
  it("says every result in plain words, whatever it finds", () => {
    const inputs: Partial<CheckInput>[] = [
      {},
      { audio: { withoutTap: false, now: false } },
      { audio: { withoutTap: false, now: true } },
      { offline: { available: false, active: false } },
      { offline: { available: true, active: false } },
      ...[0, 401, 403, 409, 500].map((status) => ({ device: { ...NO_ANSWER, status } })),
    ];
    const said = inputs.flatMap((i) => checkRows({ ...good, ...i }).map((r) => r.value));
    expect(said.filter((v) => /\/screen\/|--|docs\/|\.md\b|version|1\.2\.3/.test(v))).toEqual([]);
  });

  it("measures the clock against the state's time, else the Date header", async () => {
    let t = 1_000_000;
    const now = () => (t += 100);
    const state = screenState({ time: new Date(1_005_150).toISOString() });
    const api = new FakeApi().on("GET /api/screen/device/state", () => json(200, state));
    expect((await measure(api.fetch, now)).offsetMs).toBe(5000);
    const unpaired = new FakeApi().on("GET /api/screen/device/state", () => {
      const r = problem(401, "device_unknown");
      r.headers.set("date", new Date(1_010_150).toUTCString());
      return r;
    });
    t = 1_000_000;
    // The header has whole seconds only: 1_010_000 against the midpoint 1_000_150.
    expect((await measure(unpaired.fetch, now)).offsetMs).toBe(9850);
  });

  it("draws its rows and a sound test button", async () => {
    const api = new FakeApi().on("GET /api/screen/device/state", () => json(200, screenState()));
    document.body.replaceChildren();
    await new CheckPage({
      fetch: api.fetch,
      root: document.body,
      bundle: "1.2.3",
      viewport: () => good.viewport,
      offline: () => good.offline,
    }).start();
    const names = [...document.querySelectorAll(".lanstage-selfcheck__name")].map(
      (n) => n.textContent,
    );
    expect(names).toEqual(["Screen", "Clock", "Device", "Sound", "Offline"]);
    expect(document.querySelector(".lanstage-frame__foot")?.textContent).toBe(
      "Checks again every 5 s",
    );
    expect(document.querySelector("button.lanstage-selfcheck__unlock")).not.toBeNull();
  });

  it("shows the server's time in its header once measured, and keeps it going (#546)", async () => {
    // This kiosk's clock is ten minutes behind the server's.
    vi.useFakeTimers({ now: Date.parse("2026-01-01T11:50:00Z") });
    try {
      const time = () => new Date(Date.now() + 600_000).toISOString();
      const api = new FakeApi().on("GET /api/screen/device/state", () =>
        json(200, screenState({ time: time() })),
      );
      document.body.replaceChildren();
      await new CheckPage({
        fetch: api.fetch,
        root: document.body,
        bundle: "1.2.3",
        viewport: () => good.viewport,
        offline: () => good.offline,
      }).start();
      const clock = () => document.querySelector(".lanstage-frame__clock")?.textContent;
      expect(clock()).toBe("12:00");
      expect(document.querySelector(".lanstage-frame__date")?.textContent).toBe("Thu 1 Jan");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(clock()).toBe("12:01");
    } finally {
      vi.useRealTimers();
    }
  });

  it("checks again only once the last check ended, and a late answer never lands over a newer one", async () => {
    vi.useFakeTimers();
    try {
      let reads = 0;
      const api = new FakeApi().on("GET /api/screen/device/state", () =>
        // The second read hangs, as on a slow uplink; the others answer at once.
        ++reads === 2 ? new Promise<Response>(() => undefined) : json(200, screenState()),
      );
      document.body.replaceChildren();
      await new CheckPage({
        fetch: api.fetch,
        root: document.body,
        bundle: "1.2.3",
        viewport: () => good.viewport,
        offline: () => good.offline,
      }).start();
      const device = () =>
        [...document.querySelectorAll(".lanstage-selfcheck__row")].find(
          (li) => li.querySelector(".lanstage-selfcheck__name")?.textContent === "Device",
        )?.className;
      const answered = device();
      await vi.advanceTimersByTimeAsync(5000);
      expect(reads).toBe(2);
      // No third read while the second is out.
      await vi.advanceTimersByTimeAsync(5000);
      expect(reads).toBe(2);
      document.querySelector<HTMLButtonElement>("button.lanstage-selfcheck__unlock")?.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(reads).toBe(3);
      // The hung read (out since 5 s) gives up with no answer, after the tap's check answered;
      // the next timed check (5 s later) is not due yet.
      await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS - 5000 + 100);
      expect(reads).toBe(3);
      expect(answered).toContain("--ok");
      expect(device()).toBe(answered);
    } finally {
      vi.useRealTimers();
    }
  });
});
