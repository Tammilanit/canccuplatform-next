// @vitest-environment happy-dom
/**
 * The virtual screen (contracts/screen.md, A zone for a session): a zone drawn for a signed-in
 * person over the zone's own paths, without a heartbeat, and a preview posted by the framing page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clockText, dateText } from "../src/frames.js";
import { LIVE_MESSAGE, PREVIEW_DRAWN, PREVIEW_MESSAGE, VirtualScreen } from "../src/virtual.js";
import { FakeApi, json, problem, screenState } from "./fake.js";

const T0 = Date.parse("2026-01-01T18:40:00Z");
const ZONE_STATE = "/api/screen/zones/main/state";
const ZONE_STREAM = "/api/screen/zones/main/stream";
const mirror = { id: "mirror", name: "Main hall", mirror: true };

/** The zone's own stream, open, as the fake API's device stream is. */
const streaming = (api: FakeApi): FakeApi => api.on(`GET ${ZONE_STREAM}`, () => api.openStream());

const ticker = (id: string, text: string, column: number) => ({
  id,
  role: "ticker",
  area: { column, row: 1, columns: 1, rows: 1 },
  layer: 0,
  rotation: "sequence",
  order: [0],
  cycle_started_at: "2026-01-01T00:00:00Z",
  idle: "logo",
  idle_view: null,
  widgets: [
    { widget: "ticker", dwell_seconds: 15, view: { text, qr: null, stale: false, empty: false } },
  ],
  claim: null,
});

function setup(api: FakeApi, portrait = false) {
  document.body.replaceChildren();
  return new VirtualScreen({
    fetch: api.fetch,
    root: document.body,
    bundle: "1.0.0",
    zone: "main",
    portrait,
    reload: () => undefined,
    reducedMotion: () => false,
  });
}

const frameText = (): string =>
  document.body.querySelector(".lanstage-frame__title")?.textContent ?? "";

describe("the virtual screen", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("draws the zone from its session paths and streams it, with no heartbeat", async () => {
    const api = streaming(new FakeApi()).on(`GET ${ZONE_STATE}`, () =>
      json(200, screenState({ device: mirror })),
    );
    const zone = setup(api);
    await zone.start();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(document.body.querySelector(".lanstage-layout")).not.toBeNull();
    expect(api.calls).toContain(`GET ${ZONE_STATE}`);
    expect(api.calls).toContain(`GET ${ZONE_STREAM}`);
    expect(api.calls.some((c) => c.includes("/device/"))).toBe(false);
    zone.live.stop();
  });

  it("builds each push on the one before it, and takes a pushed theme", async () => {
    const playing = screenState({
      device: mirror,
      layout: { id: "pulse", aspect: "16:9", grid: { columns: 2, rows: 1 } },
      regions: [ticker("a", "A", 1), ticker("b", "B", 2)],
    });
    const api = streaming(new FakeApi()).on(`GET ${ZONE_STATE}`, () => json(200, playing));
    const zone = setup(api);
    await zone.start();
    await vi.advanceTimersByTimeAsync(100);
    // The ticker's lines, without the "Info" label every ticker carries.
    const layout = () =>
      [...document.body.querySelectorAll(".lanstage-layout .lanstage-widget__line")]
        .map((l) => l.textContent)
        .join("");
    expect(layout()).toBe("AB");
    api.send("widget", { state_version: 4, region_id: "a", index: 0, view: { text: "A2" } });
    api.send("widget", { state_version: 5, region_id: "b", index: 0, view: { text: "B2" } });
    await vi.advanceTimersByTimeAsync(2000);
    expect(layout()).toBe("A2B2");
    // happy-dom loads no stylesheet and logs the one it is asked for: only the link counts here.
    const theme = { ...playing.theme, revision: 3, tokens_css_url: "/theming/a/t3.css" };
    api.send("theme", { state_version: 6, theme });
    await vi.advanceTimersByTimeAsync(100);
    const tokens = document.head.querySelector('link[data-theme="tokens"]');
    expect(tokens?.getAttribute("href")).toBe("/theming/a/t3.css");
    expect(zone.live.state?.theme.revision).toBe(3);
    expect(layout()).toBe("A2B2");
    zone.live.stop();
  });

  it("never reloads itself into the bundle a state names: the Studio's frames stay put", async () => {
    const newer = screenState({ device: mirror, bundle: { version: "2.0.0" } });
    const api = streaming(new FakeApi()).on(`GET ${ZONE_STATE}`, () => json(200, newer));
    const reload = vi.fn();
    document.body.replaceChildren();
    const zone = new VirtualScreen({
      fetch: api.fetch,
      root: document.body,
      bundle: "1.0.0",
      zone: "main",
      portrait: false,
      reload,
      reducedMotion: () => false,
    });
    await zone.start();
    api.send("state", { ...newer, state_version: 4, bundle: { version: "3.0.0" } });
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(reload).not.toHaveBeenCalled();
    expect(api.calls.some((c) => c.includes("/screen/b/"))).toBe(false);
    zone.live.stop();
  });

  it("says the zone is gone when its stream answers 404, rather than retry", async () => {
    let gone = false;
    const api = new FakeApi()
      .on(`GET ${ZONE_STATE}`, () =>
        gone ? problem(404, "not_found") : json(200, screenState({ device: mirror })),
      )
      .on(`GET ${ZONE_STREAM}`, () => (gone ? problem(404, "not_found") : api.openStream()));
    const zone = setup(api);
    await zone.start();
    await vi.advanceTimersByTimeAsync(100);
    expect(document.body.querySelector(".lanstage-layout")).not.toBeNull();
    gone = true;
    api.dropStream();
    await vi.advanceTimersByTimeAsync(5000);
    expect(frameText()).toBe("No such zone");
    expect(zone.live.running).toBe(false);
    expect(document.body.querySelector(".lanstage-offline-marker")).toBeNull();
    const connects = api.calls.filter((c) => c === `GET ${ZONE_STREAM}`).length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.calls.filter((c) => c === `GET ${ZONE_STREAM}`)).toHaveLength(connects);
  });

  it("asks for a portrait screen's state when the page stands for one", async () => {
    const api = new FakeApi().on(`GET ${ZONE_STATE}?orientation=portrait`, () =>
      json(200, screenState({ device: mirror })),
    );
    const zone = setup(api, true);
    await zone.start();
    expect(api.calls).toContain(`GET ${ZONE_STREAM}?orientation=portrait`);
    zone.live.stop();
  });

  for (const [status, code, title] of [
    [401, "not_signed_in", "Sign in to see this zone"],
    [403, "missing_right", "No access to this zone"],
    [404, "not_found", "No such zone"],
  ] as const) {
    it(`says what to do on ${status}`, async () => {
      const api = new FakeApi().on(`GET ${ZONE_STATE}`, () => problem(status, code));
      await setup(api).start();
      expect(frameText()).toBe(title);
      expect(api.calls).not.toContain(`GET ${ZONE_STREAM}`);
    });
  }

  it("dates and clocks the header of a frame it shows, and keeps it going (#546)", async () => {
    const api = new FakeApi().on(`GET ${ZONE_STATE}`, () => problem(403, "forbidden"));
    await setup(api).start();
    const clock = () => document.body.querySelector(".lanstage-frame__clock")?.textContent;
    expect(clock()).toBe(clockText(T0));
    expect(document.body.querySelector(".lanstage-frame__date")?.textContent).toBe(dateText(T0));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(clock()).toBe(clockText(T0 + 60_000));
  });

  it("turns its clock over just after the minute, whatever phase it started at (#1100)", async () => {
    vi.setSystemTime(T0 + 500);
    const api = new FakeApi().on(`GET ${ZONE_STATE}`, () => problem(403, "forbidden"));
    await setup(api).start();
    const clock = () => document.body.querySelector(".lanstage-frame__clock")?.textContent;
    await vi.advanceTimersByTimeAsync(59_500 - 1);
    expect(clock()).toBe(clockText(T0));
    await vi.advanceTimersByTimeAsync(100);
    expect(clock()).toBe(clockText(T0 + 60_000));
  });

  it("retries while the server does not answer", async () => {
    let up = false;
    const api = streaming(new FakeApi()).on(`GET ${ZONE_STATE}`, () =>
      up ? json(200, screenState({ device: mirror })) : problem(502, "bad_gateway"),
    );
    const zone = setup(api);
    await zone.start();
    expect(frameText()).toBe("Connecting…");
    up = true;
    await vi.advanceTimersByTimeAsync(2000);
    expect(document.body.querySelector(".lanstage-layout")).not.toBeNull();
    zone.live.stop();
  });

  it("draws a preview its framing page posts, lets the live zone go and says it drew it", async () => {
    const api = streaming(new FakeApi()).on(`GET ${ZONE_STATE}`, () =>
      json(200, screenState({ device: mirror })),
    );
    const zone = setup(api);
    await zone.start();
    const parent = { postMessage: vi.fn() };
    const here = "https://alpha.test";
    const message = (source: unknown, origin: string, data: unknown): MessageEvent => {
      const event = new MessageEvent("message", { data, origin });
      Object.defineProperty(event, "source", { value: source });
      return event;
    };
    const state = screenState({
      device: { id: "preview", name: "Lobby", mirror: true },
      zone: { key: "lobby", name: "Lobby", epoch: "preview" },
    });
    // Not from the framing page, not from this origin, or not a state: ignored.
    zone.preview(
      message({ postMessage: vi.fn() }, here, { type: PREVIEW_MESSAGE, state }),
      parent,
      here,
    );
    zone.preview(
      message(parent, "https://evil.test", { type: PREVIEW_MESSAGE, state }),
      parent,
      here,
    );
    zone.preview(message(parent, here, { type: PREVIEW_MESSAGE, state: {} }), parent, here);
    expect(zone.live.running).toBe(true);
    // A refused post is never answered, so the Studio keeps Publish held.
    expect(parent.postMessage).not.toHaveBeenCalled();
    zone.preview(message(parent, here, { type: PREVIEW_MESSAGE, state, id: 7 }), parent, here);
    expect(zone.live.running).toBe(false);
    expect(document.body.querySelector(".lanstage-layout")).not.toBeNull();
    // Answered once the look is in place (the same sheets here): the next turn of the event loop.
    await vi.advanceTimersByTimeAsync(0);
    expect(parent.postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: PREVIEW_DRAWN, id: 7 },
      here,
    );
  });

  // #900 C: the answer came before the draft's sheets had loaded, and the old sheet went at once,
  // so the preview drew a moment with no look at all, and Publish was let go on a half-drawn frame.
  it("answers a preview only once its look's sheets have loaded, keeping the old look till then", async () => {
    const live = screenState({ device: mirror });
    const api = streaming(new FakeApi()).on(`GET ${ZONE_STATE}`, () => json(200, live));
    const zone = setup(api);
    await zone.start();
    const parent = { postMessage: vi.fn() };
    const here = "https://alpha.test";
    const event = new MessageEvent("message", {
      origin: here,
      data: {
        type: PREVIEW_MESSAGE,
        id: 9,
        state: { ...live, theme: { ...live.theme, tokens_css_url: "/theming/studio/tokens.css" } },
      },
    });
    Object.defineProperty(event, "source", { value: parent });
    const links = () =>
      [...document.head.querySelectorAll('link[data-theme="tokens"]')].map((l) =>
        l.getAttribute("href"),
      );
    const before = links();
    zone.preview(event, parent, here);
    await vi.advanceTimersByTimeAsync(100);
    // The new sheet is on its way and the old one still draws the screen: nothing answered yet.
    expect(links()).toEqual([...before, "/theming/studio/tokens.css"]);
    expect(parent.postMessage).not.toHaveBeenCalled();
    document.head
      .querySelector('link[href="/theming/studio/tokens.css"]')
      ?.dispatchEvent(new Event("load"));
    await vi.advanceTimersByTimeAsync(0);
    expect(links()).toEqual(["/theming/studio/tokens.css"]);
    expect(parent.postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: PREVIEW_DRAWN, id: 9 },
      here,
    );
  });

  it("still answers a preview whose sheet never loads, so the Studio is not held for good", async () => {
    const live = screenState({ device: mirror });
    const api = streaming(new FakeApi()).on(`GET ${ZONE_STATE}`, () => json(200, live));
    const zone = setup(api);
    await zone.start();
    const parent = { postMessage: vi.fn() };
    const here = "https://alpha.test";
    const event = new MessageEvent("message", {
      origin: here,
      data: {
        type: PREVIEW_MESSAGE,
        id: 10,
        state: { ...live, theme: { ...live.theme, css_url: "/theming/studio/slow.css" } },
      },
    });
    Object.defineProperty(event, "source", { value: parent });
    zone.preview(event, parent, here);
    await vi.advanceTimersByTimeAsync(1000);
    expect(parent.postMessage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(parent.postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: PREVIEW_DRAWN, id: 10 },
      here,
    );
  });

  /** A preview post of `state` with `id`, from the framing page `parent`. */
  const posted = (state: unknown, id: number, parent: unknown) => {
    const event = new MessageEvent("message", {
      origin: "https://alpha.test",
      data: { type: PREVIEW_MESSAGE, id, state },
    });
    Object.defineProperty(event, "source", { value: parent });
    return event;
  };

  // #1328: the sheets' 5 s and then the fonts' 5 s added up to 10 s, past the Studio's 8 s wait.
  it("answers within the Studio's wait when a slow sheet is followed by a slow font", async () => {
    const live = screenState({ device: mirror });
    const api = streaming(new FakeApi()).on(`GET ${ZONE_STATE}`, () => json(200, live));
    const zone = setup(api);
    await zone.start();
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { ready: new Promise(() => undefined), addEventListener: () => undefined },
    });
    try {
      const parent = { postMessage: vi.fn() };
      const state = { ...live, theme: { ...live.theme, css_url: "/theming/studio/slower.css" } };
      zone.preview(posted(state, 11, parent), parent, "https://alpha.test");
      await vi.advanceTimersByTimeAsync(7000);
      expect(parent.postMessage).toHaveBeenCalledExactlyOnceWith(
        { type: PREVIEW_DRAWN, id: 11 },
        "https://alpha.test",
      );
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });

  // #1328: a second post naming the sheet the first is still loading found it in place and was
  // answered at once, while the old sheet still drew the screen.
  it("waits for a sheet still loading when a second preview names it too", async () => {
    const live = screenState({ device: mirror });
    const api = streaming(new FakeApi()).on(`GET ${ZONE_STATE}`, () => json(200, live));
    const zone = setup(api);
    await zone.start();
    const parent = { postMessage: vi.fn() };
    const state = { ...live, theme: { ...live.theme, css_url: "/theming/studio/twice.css" } };
    zone.preview(posted(state, 12, parent), parent, "https://alpha.test");
    await vi.advanceTimersByTimeAsync(100);
    zone.preview(posted(state, 13, parent), parent, "https://alpha.test");
    await vi.advanceTimersByTimeAsync(100);
    expect(parent.postMessage).not.toHaveBeenCalled();
    document.head
      .querySelector('link[href="/theming/studio/twice.css"]')
      ?.dispatchEvent(new Event("load"));
    await vi.advanceTimersByTimeAsync(0);
    expect(parent.postMessage.mock.calls.map(([m]) => (m as { id: number }).id).sort()).toEqual([
      12, 13,
    ]);
  });

  it("takes a live look from the framing page: token values and the preview's chips (#784)", async () => {
    const api = streaming(new FakeApi()).on(`GET ${ZONE_STATE}`, () =>
      json(200, screenState({ device: mirror })),
    );
    const zone = setup(api);
    await zone.start();
    const parent = { postMessage: vi.fn() };
    const here = "https://alpha.test";
    const message = (source: unknown, origin: string, data: unknown): MessageEvent => {
      const event = new MessageEvent("message", { data, origin });
      Object.defineProperty(event, "source", { value: source });
      return event;
    };
    const root = document.documentElement;
    const live = {
      type: LIVE_MESSAGE,
      vars: { "--lanstage-color-primary": "#ff7a45", "--lanstage-radius": "1rem", color: "red" },
      state: { scene: "building", daypart: "morning" },
    };
    // From elsewhere: ignored.
    zone.preview(message(parent, "https://evil.test", live), parent, here);
    expect(root.style.getPropertyValue("--lanstage-color-primary")).toBe("");
    zone.preview(message(parent, here, live), parent, here);
    expect(root.style.getPropertyValue("--lanstage-color-primary")).toBe("#ff7a45");
    expect(root.style.getPropertyValue("--lanstage-radius")).toBe("1rem");
    // Only the platform's custom properties: never a property of the page itself.
    expect(root.style.getPropertyValue("color")).toBe("");
    expect(document.body.dataset.lanstageScene).toBe("building");
    expect(document.body.dataset.lanstageDaypart).toBe("morning");
    // A value of null takes a property back; an unknown chip is ignored.
    zone.preview(
      message(parent, here, {
        type: LIVE_MESSAGE,
        vars: { "--lanstage-radius": null },
        state: { daypart: "noon" },
      }),
      parent,
      here,
    );
    expect(root.style.getPropertyValue("--lanstage-radius")).toBe("");
    expect(document.body.dataset.lanstageDaypart).toBe("morning");
    // A live look is not a drawn state: the live zone keeps playing and nothing is answered.
    expect(zone.live.running).toBe(true);
    expect(parent.postMessage).not.toHaveBeenCalled();
    zone.live.stop();
  });
});
