// @vitest-environment happy-dom
// The second tick writes a countdown only when what it shows changes (#1187): a write of the same
// text is a mutation, which may lay its box out again, every second.
import { describe, expect, it } from "vitest";
import { fillCountdowns } from "../src/widget.js";

/** 18:00:00.4, so each tick below stays inside one minute of the minute counts. */
const T0 = Date.parse("2026-03-14T18:00:00.400Z");
const at = (ms: number): string => new Date(T0 + ms).toISOString();

/** A run of show's next item, a hero's chip and a seconds countdown, each `left` ms away. */
function box(runLeft: number, chipLeft: number, secondsLeft: number): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML =
    `<p class="lanstage-widget__next">Doors <time class="lanstage-widget__in" datetime="${at(runLeft)}"></time></p>` +
    `<p class="lanstage-widget__chip">Cup <time class="lanstage-widget__chip-time" datetime="${at(chipLeft)}"></time></p>` +
    `<p class="lanstage-widget__big"><time datetime="${at(secondsLeft)}"></time></p>`; // prettier-ignore
  document.body.replaceChildren(root);
  return root;
}

/** The writes a fill at `now` makes under each of `parts`, by its selector. */
function recorded(root: HTMLElement, now: number, parts: string[]): Record<string, number> {
  const watch = new MutationObserver(() => undefined);
  watch.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
  fillCountdowns(root, now);
  // happy-dom records one `textContent` write as a removal and an addition: one write, one add.
  const records = watch
    .takeRecords()
    .filter((r) => r.type !== "childList" || r.addedNodes.length > 0);
  watch.disconnect();
  return Object.fromEntries(
    parts.map((s) => {
      const part = root.querySelector(s);
      const own = records.filter((r) => part !== null && (r.target === part || part.contains(r.target))); // prettier-ignore
      return [s, own.length];
    }),
  );
}

const RUN = ".lanstage-widget__in";
const CHIP = ".lanstage-widget__chip";
const SECONDS = ".lanstage-widget__big";
const text = (root: HTMLElement, s: string): string => root.querySelector(s)?.textContent ?? "";

describe("fillCountdowns writes only what changes", () => {
  it("leaves the minute counts alone inside their minute and writes the seconds once a tick", () => {
    const root = box((8 * 60 + 43) * 60_000 - 30_000, 125 * 60_000 - 30_000, 90_000);
    fillCountdowns(root, T0);
    expect(text(root, RUN)).toBe("in 8 h 43 min");
    expect(text(root, CHIP)).toBe("Cup 2 h 5 min");
    expect(text(root, SECONDS)).toBe("00:01:30");
    for (let s = 1; s <= 20; s++) {
      const counts = recorded(root, T0 + s * 1000, [RUN, CHIP, SECONDS]); // prettier-ignore
      expect(counts, `tick ${String(s)}`).toEqual({ [RUN]: 0, [CHIP]: 0, [SECONDS]: 1 });
    }
    expect(text(root, SECONDS)).toBe("00:01:10");
  });

  it("writes the new text when the minute rolls over, and empties and hides once the item starts", () => {
    const root = box(60_000 + 2_000, 60_000 + 2_000, 90_000);
    fillCountdowns(root, T0);
    expect(text(root, RUN)).toBe("in 2 min");
    expect(text(root, CHIP)).toBe("Cup 2 min");
    fillCountdowns(root, T0 + 3_000);
    expect(text(root, RUN)).toBe("in 1 min");
    expect(text(root, CHIP)).toBe("Cup 1 min");
    fillCountdowns(root, T0 + 63_000);
    expect(text(root, RUN)).toBe("");
    expect(root.querySelector<HTMLElement>(CHIP)?.hidden).toBe(true);
    // Started: nothing more to write on the ticks that follow.
    const counts = recorded(root, T0 + 64_000, [RUN, CHIP]);
    expect(counts).toEqual({ [RUN]: 0, [CHIP]: 0 });
  });

  it("keeps the first-fill rule: a time that holds the server's text stays untouched", () => {
    const root = box(60_000, 60_000, 90_000);
    const run = root.querySelector<HTMLElement>(RUN);
    if (run === null) throw new Error("no run of show");
    run.textContent = "soon";
    fillCountdowns(root, T0);
    expect(run.textContent).toBe("soon");
    expect(run.dataset.lanstageCountdown).toBeUndefined();
  });
});
