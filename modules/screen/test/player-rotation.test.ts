import { describe, expect, it } from "vitest";
import { buildRegions, shownAt as serverShownAt } from "../src/compose/build.js";
import type { BuildInput, RegionView } from "../src/compose/build.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { positionOf, shownAt } from "../player/src/rotation.js";
import { ALL_LIVE, liveFacts } from "./pool-facts.js";

// The player runs the rotation itself between pushes (the diff leaves cycles and shuffles out), so
// it must reach the order the server's builder would give at the same moment.
const T0 = Date.parse("2026-01-01T12:00:07Z");

function build(nowMs: number, rotation: "sequence" | "shuffle"): RegionView {
  const facts: ZoneFacts = {
    now: new Date(nowMs),
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
  };
  const input: BuildInput = {
    zone: {
      key: "main",
      layoutId: null,
      regions: {
        rail: {
          rotation,
          widgets: [
            { widget: "clock", props: { dwell_seconds: 5 } },
            { widget: "qr", props: { url: "/a/", dwell_seconds: 7 } },
            { widget: "agenda_now" },
            { widget: "qr", props: { url: "/b/" } },
            { widget: "qr", props: { url: "/c/", dwell_seconds: 9 } },
          ],
        },
      },
    },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts,
  };
  return buildRegions(input).regions.find((r) => r.id === "rail") as RegionView;
}

/** The widget the server's state at `at` says is on screen at `at`. */
function serverShown(at: number, rotation: "sequence" | "shuffle"): number | null {
  const r = build(at, rotation);
  let left = at - Date.parse(r.cycle_started_at);
  for (const i of r.order) {
    left -= (r.widgets[i]?.dwell_seconds ?? 0) * 1000;
    if (left < 0) return i;
  }
  return null;
}

describe("the player's rotation", () => {
  it("shows what the server's builder would, in sequence and shuffled, cycles after the state", () => {
    for (const rotation of ["sequence", "shuffle"] as const) {
      const state = build(T0, rotation);
      for (let s = 0; s < 400; s += 3) {
        const at = T0 + s * 1000;
        const index = shownAt(state, "main", at).index;
        expect(index, `${rotation} at +${s}s`).toBe(serverShown(at, rotation));
        // Studio's "Now:" line reads the same widget from the same state (src/studio/now-line.ts).
        expect(serverShownAt(state, "main", at)).toBe(index === null ? null : state.widgets[index]);
      }
    }
  });

  it("says when the shown widget changes, on whole seconds", () => {
    const state = build(T0, "sequence");
    const now = shownAt(state, "main", T0);
    expect(now.until % 1000).toBe(0);
    expect(now.until).toBeGreaterThan(T0);
    expect(shownAt(state, "main", now.until).index).not.toBe(now.index);
  });

  it("shows nothing when every widget is empty", () => {
    const state = { ...build(T0, "sequence"), order: [] };
    expect(shownAt(state, "main", T0)).toEqual({ index: null, until: Infinity });
  });

  it("turns a pool box's graphs on the epoch, the same on two screens holding one push (#1257)", () => {
    const online = (now: Date) =>
      buildRegions({ zone: { key: "main", layoutId: "dashboard", regions: {} }, windowLayoutId: null, themeLayouts: [], portrait: false, facts: { ...liveFacts(ALL_LIVE), now } }).regions.find((r) => r.id === "online") as RegionView; // prettier-ignore
    const a = online(liveFacts(ALL_LIVE).now);
    const cycleMs = a.order.reduce((s, i) => s + (a.widgets[i]?.dwell_seconds ?? 0), 0) * 1000;
    const start = Date.parse(a.cycle_started_at);
    // Screen A has held its state since cycle N; screen B (re)connected in cycle N + 1.
    const b = online(new Date(start + cycleMs + 1000));
    const graphAt = (r: RegionView, at: number) => {
      const i = shownAt(r, "main", at).index;
      return i !== null && r.widgets[i]?.widget === "activity_graph" ? i : null;
    };
    const slot = a.order.indexOf(a.graphs?.[0] ?? -1);
    const turnAt = (cycle: number) =>
      start + cycle * cycleMs + a.order.slice(0, slot).reduce((s, i) => s + (a.widgets[i]?.dwell_seconds ?? 0), 0) * 1000 + 1000; // prettier-ignore
    const shown = [0, 1, 2].map((c) => graphAt(a, turnAt(c)));
    expect(shown.every((g) => g !== null)).toBe(true);
    // The next cycle goes on to the next graphs (two turns a cycle here, so the next two).
    expect(shown[1]).not.toBe(shown[0]);
    expect(shown[2]).not.toBe(shown[1]);
    for (const c of [1, 2]) {
      const at = turnAt(c);
      expect(graphAt(b, at)).toBe(shown[c]);
      expect(serverShownAt(a, "main", at)).toBe(a.widgets[shown[c] as number]);
      // The pool's variety check finds the cycle's graph at its place (pool-place.ts).
      expect(positionOf(a, shown[c] as number, at)).toBe(slot);
    }
  });
});
