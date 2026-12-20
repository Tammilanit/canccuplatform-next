/**
 * The screens' hold on Moments' stories (test/stack/stories.mjs, #1327): off from the screens
 * until the driver lets go, once, and back on when a run is stopped by a signal.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { holdStoriesOff } from "./stack/stories.mjs";

/** The storyboards' API as the stack answers it, on stories `a` (on) and `b` (off). */
function fakeDemo() {
  let doc = {
    revision: 1,
    stories: [
      { key: "a", enabled: true },
      { key: "b", enabled: false },
    ],
  };
  const puts: boolean[][] = [];
  const demo = {
    call: (method: string, _path: string, o?: { body: typeof doc }) => {
      if (method === "PUT" && o !== undefined) {
        puts.push(o.body.stories.map((s) => s.enabled));
        doc = { revision: doc.revision + 1, stories: o.body.stories };
      }
      return Promise.resolve({ status: 200, body: doc });
    },
  };
  return { demo, puts, on: () => doc.stories.filter((s) => s.enabled).map((s) => s.key) };
}

afterEach(() => {
  process.removeAllListeners("SIGINT");
  process.removeAllListeners("SIGTERM");
  vi.restoreAllMocks();
});

describe("the screens' hold on the stories", () => {
  it("keeps them off until released, then puts back the ones that were on, once", async () => {
    const { demo, puts, on } = fakeDemo();
    const release = await holdStoriesOff(demo, () => undefined);
    expect(on()).toEqual([]);
    await release();
    expect(on()).toEqual(["a"]);
    await release();
    expect(puts.length).toBe(2);
  });

  it("puts them back when the run is stopped by a signal", async () => {
    const { demo, on } = fakeDemo();
    const exit = vi.spyOn(process, "exit").mockImplementation(() => {
      return undefined as never;
    });
    await holdStoriesOff(demo, () => undefined);
    process.emit("SIGTERM");
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(130);
    });
    expect(on()).toEqual(["a"]);
  });
});
