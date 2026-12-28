// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Player } from "../src/player.js";
import { setLanguage } from "../src/words.js";
import { FakeApi, fakeNav, json, problem, screenState } from "./fake.js";

const T0 = Date.parse("2026-01-01T18:40:00Z");

function setup(api: FakeApi) {
  document.body.replaceChildren();
  const player = new Player({ fetch: api.fetch, nav: fakeNav(""), root: document.body, bundle: "1.0.0" }); // prettier-ignore
  return player;
}
const text = (): string => document.body.textContent;
const settle = async (ms = 0): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms);
};
const tenant = (language: string) => ({
  id: "alpha",
  name: "Demo Event",
  time_zone: "UTC",
  status: "live",
  language,
});

describe("the frames in the event's language (#1606)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
  });
  afterEach(() => {
    vi.useRealTimers();
    setLanguage("en");
  });

  it("pairs in the language the page was served in, before any state names one", async () => {
    setLanguage("fi"); // what main.ts does with <html lang="fi">
    const api = new FakeApi()
      .on("GET /api/screen/device/state", () => problem(401, "device_unknown"))
      .on("GET /api/tenants/current", () => json(200, { id: "alpha", name: "Demo Event" }))
      .on("POST /api/screen/pairing", () =>
        json(201, {
          pairing_id: "pr_1",
          code: "K7Q49WXP",
          expires_at: new Date(T0 + 581_000).toISOString(),
          poll_seconds: 2,
        }),
      )
      .on("GET /api/screen/pairing/pr_1", () => json(200, { status: "waiting" }));
    const player = setup(api);
    await player.start();
    await settle();
    expect(text()).toContain("Parita tämä näyttö");
    expect(text()).toContain("Odotetaan järjestäjää…");
    expect(text()).toContain("Koodi vanhenee 9:41 kuluttua");
    expect(text()).not.toContain("Pair this screen");
  });

  it("says in Finnish that nothing plays until the screen is at the venue (#1699)", async () => {
    setLanguage("fi");
    const api = new FakeApi().on("GET /api/screen/device/state", () =>
      problem(403, "venue_ip_refused"),
    );
    const player = setup(api);
    await player.start();
    await settle();
    expect(text()).toContain("Mitään ei näytetä ennen kuin tämä näyttö on tapahtumapaikalla");
    expect(text()).not.toContain("estetty");
  });

  it("follows the state's language, and back again, without a reload", async () => {
    let language = "fi";
    const api = new FakeApi().on("GET /api/screen/device/state", () =>
      json(200, screenState({ zone: null, tenant: tenant(language) })),
    );
    const player = setup(api);
    await player.start();
    await settle();
    expect(text()).toContain("Paritettu. Odotetaan aluetta.");
    expect(document.documentElement.lang).toBe("fi");
    language = "en";
    await player.start();
    await settle();
    expect(text()).toContain("Paired. Waiting for a zone.");
    expect(document.documentElement.lang).toBe("en");
  });
});
