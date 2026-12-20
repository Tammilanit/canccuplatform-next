// @vitest-environment happy-dom
/**
 * How long a preview posted by the framing page waits for its look (#1328; contracts/screen.md, A
 * zone for a session): one deadline for its sheets and fonts under the Studio's 8 s wait, and a
 * sheet still loading awaited by every post that names it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PREVIEW_DRAWN, PREVIEW_MESSAGE, VirtualScreen } from "../src/virtual.js";
import { FakeApi, json, screenState } from "./fake.js";

const T0 = Date.parse("2026-01-01T18:40:00Z");
const ZONE_STATE = "/api/screen/zones/main/state";
const ZONE_STREAM = "/api/screen/zones/main/stream";
const mirror = { id: "mirror", name: "Main hall", mirror: true };

const streaming = (api: FakeApi): FakeApi => api.on(`GET ${ZONE_STREAM}`, () => api.openStream());

function setup(api: FakeApi) {
  document.body.replaceChildren();
  return new VirtualScreen({
    fetch: api.fetch,
    root: document.body,
    bundle: "1.0.0",
    zone: "main",
    portrait: false,
    reload: () => undefined,
    reducedMotion: () => false,
  });
}

describe("a preview's wait for its look", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
  });
  afterEach(() => {
    vi.useRealTimers();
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
});
