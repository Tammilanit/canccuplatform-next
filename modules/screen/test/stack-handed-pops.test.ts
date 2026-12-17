import { afterEach, describe, expect, it, vi } from "vitest";
import { withPops } from "./stack/handed-pops.mjs";

type Widget = { widget: string; view: Record<string, unknown> };
type Region = {
  role: string;
  order: number[];
  widgets: Widget[];
  claim: { content: Record<string, unknown> } | null;
};

const zone = () => ({
  display: { motion_level: "lively" },
  regions: [
    { role: "full", order: [], widgets: [], claim: null },
    { role: "rail", order: [0], widgets: [{ widget: "agenda_now", view: {} }], claim: null },
  ] as Region[],
});

const at = (iso: unknown) => Date.parse(String(iso));
const MIN = 60_000;

afterEach(() => vi.useRealTimers());

// A shot late in a long shard is drawn long after the module was imported: its bar and its effects
// must still be where the frame has them, not run out (the review's finding on #1249).
describe("withPops counts the milestone's times from the moment it is handed", () => {
  it("draws the full screen's bar, reached time and effects from the call, not from import", () => {
    vi.useFakeTimers();
    const now = Date.now() + 30 * MIN;
    vi.setSystemTime(now);
    const full = withPops("pvb-r5-03-milestone-full")(zone()).regions.find(
      (r) => r.role === "full",
    );
    const content = full?.claim?.content as Record<string, Record<string, unknown> | string>;
    expect(at(content.reached_at)).toBe(now - 20_000);
    expect(at((content.drain as Record<string, unknown>).at)).toBe(now + 40_000);
    expect(at((content.fx as Record<string, unknown>).from)).toBe(now - 20_000);
  });

  it("draws the box's bar and its stay from the call too", () => {
    vi.useFakeTimers();
    const now = Date.now() + 30 * MIN;
    vi.setSystemTime(now);
    const rail = withPops("milestone-party")(zone()).regions.find((r) => r.role === "rail");
    const box = rail?.widgets.find((w) => w.widget === "milestone")?.view;
    expect(at(box?.reached_at)).toBe(now - 2 * MIN);
    expect(at((box?.drain as Record<string, unknown>).at)).toBe(now + 3 * MIN);
    expect(at(box?.until)).toBe(now + 3 * MIN);
  });

  it("hands frame r5-04's box with its line and its bar at the frame's 42 % when drawn", () => {
    vi.useFakeTimers();
    const now = Date.now() + 30 * MIN;
    vi.setSystemTime(now);
    const rail = withPops("pvb-r5-04-milestone-box")(zone()).regions.find((r) => r.role === "rail");
    const box = rail?.widgets.find((w) => w.widget === "milestone")?.view;
    const drain = box?.drain as Record<string, unknown>;
    // The player's bar (widget.ts, barSpan): empty at `at`, full one span before it.
    const span = at(drain.end) - at(drain.at);
    expect(Math.round(((at(drain.at) - now) / span) * 100)).toBe(42);
    expect(box?.reached_text).toBe("reached 23:07 · since the doors");
    expect(rail?.order.at(-1)).toBe((rail?.widgets.length ?? 0) - 1);
  });
});
