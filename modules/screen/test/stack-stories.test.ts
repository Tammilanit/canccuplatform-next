/**
 * The screens shots with the event's storyboards off (test/stack/stories.mjs, #813): a preset's
 * round on the main hall's hero (Meal is served, which the fixture's Dinner starts when a run
 * begins in the hour after midnight) failed the Pulse's checks of the screens it does not belong
 * to. The hold (#1327) keeps them off from the screens until the driver lets go, once, and puts
 * them back when a run is stopped by a signal.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { airForRound, holdStoriesOff, roundOf, storiesHeld, storiesOff } from "./stack/stories.mjs";
import { studioShots } from "./stack/studio-shots.mjs";

const PATH = "/api/moments/storyboards";

interface Story {
  key: string;
  enabled: boolean;
}

/** Moments' storyboards as the API keeps them, and every call made; any other path is down. */
function moments(stories: Story[], refuse: number | null = null) {
  const doc = { stories: structuredClone(stories), revision: 4 };
  const calls: string[] = [];
  const on = () => doc.stories.filter((s) => s.enabled).map((s) => s.key);
  const demo = {
    call: (method: string, path: string, o?: { body?: unknown }) => {
      const body = o?.body as { stories: Story[]; revision: number } | undefined;
      if (path !== PATH) {
        calls.push(`${method} ${path}`);
        return Promise.reject(new Error(`${path}: the stack is down`));
      }
      if (method === "GET") {
        calls.push(`GET on: ${on().join(",")}`);
        return Promise.resolve({ status: 200, body: structuredClone(doc) });
      }
      if (refuse !== null) return Promise.resolve({ status: refuse, body: { code: "refused" } });
      if (body?.revision !== doc.revision)
        return Promise.resolve({ status: 409, body: { code: "version_conflict" } });
      doc.stories = body.stories;
      doc.revision += 1;
      calls.push(`PUT on: ${on().join(",")}`);
      return Promise.resolve({ status: 200, body: structuredClone(doc) });
    },
  };
  return { demo, doc, calls, on };
}

const STORIES = [
  { key: "doors_open", enabled: true },
  { key: "meal_served", enabled: true },
  { key: "sponsor_thanks", enabled: false },
];

describe("the storyboards while the screens are shot", () => {
  it("are all turned off, then back on as they were, against the revision read each time", async () => {
    const { demo, doc, calls } = moments(STORIES);
    const back = await storiesOff(demo);
    expect(doc.stories.filter((s) => s.enabled)).toEqual([]);
    await back();
    expect(doc.stories).toEqual(STORIES);
    expect(doc.revision).toBe(6);
    expect(calls).toEqual([
      "GET on: doors_open,meal_served",
      "PUT on: ",
      "GET on: ",
      "PUT on: doors_open,meal_served",
    ]);
  });

  it("are left alone when none is on", async () => {
    const off = STORIES.map((s) => ({ ...s, enabled: false }));
    const { demo, calls } = moments(off);
    const back = await storiesOff(demo);
    await back();
    expect(calls).toEqual(["GET on: "]);
  });

  it("fail the screens with what was asked when Moments refuses", async () => {
    const { demo } = moments(STORIES, 403);
    await expect(storiesOff(demo)).rejects.toThrow(/turning the storyboards off: HTTP 403/);
  });
});

afterEach(() => {
  process.removeAllListeners("SIGINT");
  process.removeAllListeners("SIGTERM");
  vi.restoreAllMocks();
});

describe("the screens' hold on the stories", () => {
  it("keeps them off until released, then puts back the ones that were on, once", async () => {
    const { demo, calls, on } = moments(STORIES);
    const release = await holdStoriesOff(demo, () => undefined);
    expect(on()).toEqual([]);
    await release();
    expect(on()).toEqual(["doors_open", "meal_served"]);
    await release();
    expect(calls.filter((c) => c.startsWith("PUT")).length).toBe(2);
  });

  it("puts them back when the run is stopped by a signal", async () => {
    const { demo, on } = moments(STORIES);
    const exit = vi.spyOn(process, "exit").mockImplementation(() => {
      return undefined as never;
    });
    await holdStoriesOff(demo, () => undefined);
    process.emit("SIGTERM");
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(130);
    });
    expect(on()).toEqual(["doors_open", "meal_served"]);
  });
});

describe("which groups hold the stories off", () => {
  it("are the screens, and the Theme studio also in a run without the screens", () => {
    for (const group of ["screens", "theming"])
      expect(storiesHeld((g: string) => g === group)).toBe(true);
  });

  it("are never the moments group, which shoots the stories themselves", () => {
    expect(storiesHeld((g: string) => g === "moments" || g === "agenda")).toBe(false);
  });
});

/** Moments' running moments as `GET /api/moments/moments` lists them, highest rank first. */
const clockRound = {
  id: "m_clock",
  rule_id: "story:starting_soon",
  source: { ref: "item:it_semis" },
};
const testRound = {
  id: "m_test",
  rule_id: "story:match_called",
  source: { ref: "take:2026-12-19T14:55:01.000Z" },
};

describe("a test-fired preset's round", () => {
  it("is its own run's moment, not a round the stack's clock fired before it", () => {
    const body = { moments: [clockRound, testRound] };
    expect(roundOf(body, "match_called", "take:2026-12-19T14:55:01.000Z")).toBe(testRound);
  });

  it("is not found while its run has none on air", () => {
    expect(roundOf({ moments: [clockRound] }, "match_called", "take:x")).toBeUndefined();
  });
});

describe("main's hero before a preset is test-fired", () => {
  /** Moments with these runs; every call and the clearing, in order. */
  function air(runs: { id: string; status: string; test: boolean }[]) {
    const calls: string[] = [];
    const moments = (method: string, path: string) => {
      calls.push(`${method} ${path}`);
      const body = method === "GET" ? { runs } : {};
      return Promise.resolve({ status: 200, body });
    };
    const clear = () => {
      calls.push("clear");
      return Promise.resolve();
    };
    return { moments, clear, calls };
  }

  it("stops each live run the clock fired, then ends whatever is still on air", async () => {
    const { moments, clear, calls } = air([
      { id: "r_clock", status: "live", test: false },
      { id: "r_test", status: "live", test: true },
      { id: "r_done", status: "ended", test: false },
    ]);
    await airForRound(moments, clear);
    expect(calls).toEqual([
      "GET /api/moments/storyboards",
      "POST /api/moments/storyboards/runs/r_clock/stop",
      "clear",
    ]);
  });
});

describe("the storyboards while the Screen studio is shot", () => {
  // Its live views play the main hall after the same run of show (#1333); a run without the
  // screens group holds none off, so the studio turns them off itself.
  it("are off while the Screen studio is shot, and on again when it ends", async () => {
    const { demo, doc, calls } = moments(STORIES);
    const shot = () => Promise.resolve();
    await expect(
      studioShots({ browser: undefined, demo, at: String, cookieOn: String, shot }),
    ).rejects.toThrow(/the stack is down/);
    expect(calls.slice(0, 2)).toEqual(["GET on: doors_open,meal_served", "PUT on: "]);
    expect(calls.slice(-2)).toEqual(["GET on: ", "PUT on: doors_open,meal_served"]);
    expect(doc.stories).toEqual(STORIES);
  });
});
