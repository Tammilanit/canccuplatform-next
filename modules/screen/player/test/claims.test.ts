// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimShown } from "../src/claims.js";
import type { ClaimState } from "../src/claims.js";
import { Screen } from "../src/screen.js";
import type { Region } from "../src/state.js";
import { screenState } from "./fake.js";

const T0 = Date.parse("2026-03-14T18:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

function claim(over: Partial<ClaimState> = {}): ClaimState {
  return {
    override_id: "ov_10",
    hidden: false,
    role: "rail",
    rank: 80,
    template: "announcement",
    content: { title: "Dinner is served", body: "Café, until 19:00", level: "info" },
    steps: null,
    sound: null,
    on_end: "resume",
    starts_at: iso(T0),
    ends_at: null,
    expires_at: null,
    ...over,
  };
}

const widget = (text: string, dwell = 10) => ({
  widget: "ticker",
  template: null,
  dwell_seconds: dwell,
  view: { text, qr: null, stale: false, empty: false },
});

function region(id: string, over: Partial<Region> = {}): Region {
  return {
    id,
    role: id === "_full" ? "full" : id === "_overlay" ? "overlay" : id,
    area: { column: 1, row: 1, columns: 12, rows: 12 },
    layer: id === "_full" ? 10 : id === "_overlay" ? 11 : 0,
    rotation: "sequence",
    order: [],
    cycle_started_at: iso(T0),
    idle: id.startsWith("_") ? "blank" : "logo",
    idle_view: null,
    widgets: [],
    claim: null,
    ...over,
  };
}

/** A rail rotating A, B, C (10 s each, a cycle every 30 s from the epoch) and the synthetic two. */
function state(rail: Partial<Region> = {}, full: unknown = null, overlay: unknown = null) {
  return screenState({
    layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
    regions: [
      region("rail", {
        widgets: [widget("A"), widget("B"), widget("C")],
        order: [0, 1, 2],
        ...rail,
      }),
      region("_full", { claim: full }),
      region("_overlay", { claim: overlay }),
    ],
    display: { motion: "none", drift: false },
  });
}

let shift = 0;
const host = { serverNow: () => Date.now() + shift, reducedMotion: () => false };
/** A widget's text without the ticker's "Info" label, which every ticker carries. */
const unlabelled = (el: Element | null | undefined): string => {
  const copy = el?.cloneNode(true) as Element | undefined;
  copy?.querySelectorAll(".lanstage-widget__label").forEach((label) => {
    label.remove();
  });
  return copy?.textContent ?? "";
};
/** What a region turned to last: a turn crossfades also at `none` (#787 D5), so the one before
 * may still be leaving. */
const newest = (screen: Screen, id: string) =>
  [...screen.root.querySelectorAll(`.lanstage-region--${id} > .lanstage-widget`)].at(-1);
const text = (screen: Screen, id: string) => unlabelled(newest(screen, id));
const typeIn = (screen: Screen, id: string) => newest(screen, id)?.className ?? "";

describe("what a claim shows", () => {
  it("plays its steps in order from its start, then keeps the last until its end", () => {
    const c = claim({
      template: "hot_game",
      steps: [
        { template: "sting", content: { text: "Hot right now" }, duration_ms: 2500 },
        { template: "hot_game", content: { players: 14 }, duration_ms: 30_000 },
      ],
      expires_at: iso(T0 + 120_000),
    });
    expect(claimShown(c, T0 + 1000)).toMatchObject({ type: "sting", key: "claim:ov_10:0" });
    expect(claimShown(c, T0 + 2500)).toMatchObject({ type: "hot_game", view: { players: 14 } });
    expect(claimShown(c, T0 + 90_000)).toMatchObject({ key: "claim:ov_10:1" });
    expect(claimShown(c, T0 + 120_000)).toBeNull();
  });

  it("ends at its expiry or its planned end, whichever is first", () => {
    const c = claim({ expires_at: iso(T0 + 60_000), ends_at: iso(T0 + 30_000) });
    expect(claimShown(c, T0 + 29_999)).not.toBeNull();
    expect(claimShown(c, T0 + 30_000)).toBeNull();
  });

  it("draws `pizza_placed` as `food_status`", () => {
    expect(claimShown(claim({ template: "pizza_placed" }), T0)?.type).toBe("food_status");
  });
});

describe("claims on the screen", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 + 5000 });
    shift = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("draws a claim in its region with its template instead of the rotation", () => {
    const screen = new Screen(host);
    screen.draw(state({ claim: claim() }));
    expect(typeIn(screen, "rail")).toContain("lanstage-widget--announcement");
    expect(text(screen, "rail")).toContain("Dinner is served");
  });

  it("says a crew moment is from the crew, never who (Moments' spotlight, L15)", () => {
    const screen = new Screen(host);
    screen.draw(state({ claim: claim() }));
    // The level's label (#780), where it said "Announcement" before.
    expect(text(screen, "rail")).toContain("Info");
    const crew = claim({
      content: { title: "Pizza is here", body: "", level: "info", from_crew: true },
    });
    screen.draw(state({ claim: crew }));
    expect(text(screen, "rail")).toContain("From the crew");
    expect(text(screen, "rail")).not.toContain("Info");
    const standings = claim({
      template: "leaderboard",
      content: {
        title: "Standings",
        rows: [{ rank: 1, name: "Demo Player", points: 3 }],
        from_crew: true,
      },
    });
    screen.draw(state({ claim: standings }));
    expect(text(screen, "rail")).toContain("From the crew");
  });

  it("ends the claim on the device at its expiry, also with no word from the server", async () => {
    const screen = new Screen(host);
    screen.draw(state({ claim: claim({ expires_at: iso(T0 + 8000) }) }));
    screen.start();
    expect(text(screen, "rail")).toContain("Dinner");
    await vi.advanceTimersByTimeAsync(3000);
    // `resume`: the rotation where it would be now (A runs 0–10 s of the cycle).
    expect(text(screen, "rail")).toBe("A");
    screen.stop();
  });

  it("shows the next widget after a claim that ends with `next`", async () => {
    const screen = new Screen(host);
    screen.draw(state({ claim: claim({ on_end: "next", expires_at: iso(T0 + 8000) }) }));
    screen.start();
    await vi.advanceTimersByTimeAsync(3000);
    // Rotation is on A until 10 s; `next` skips the rest of it.
    expect(text(screen, "rail")).toBe("B");
    await vi.advanceTimersByTimeAsync(5000);
    expect(text(screen, "rail")).toBe("B");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(text(screen, "rail")).toBe("C");
    screen.stop();
  });

  it("goes on with `next` when a state drops the ended claim", () => {
    const screen = new Screen(host);
    screen.draw(state({ claim: claim({ on_end: "next" }) }));
    screen.draw(state());
    expect(text(screen, "rail")).toBe("B");
  });

  it("goes back to the rotation once widgets arrive after a `next` claim ended over none", () => {
    const screen = new Screen(host);
    screen.draw(state({ order: [], claim: claim({ on_end: "next" }) }));
    screen.draw(state({ order: [] }));
    expect(typeIn(screen, "rail")).toContain("lanstage-widget--logo");
    screen.draw(state());
    expect(text(screen, "rail")).toBe("A");
  });

  it("drops a `next` skip when the region's rotation changes", () => {
    const screen = new Screen(host);
    screen.draw(state({ claim: claim({ on_end: "next" }) }));
    screen.draw(state());
    expect(text(screen, "rail")).toBe("B");
    // B has nothing to show now; the skip into it must not outlive the old rotation.
    screen.draw(state({ order: [0, 2] }));
    expect(text(screen, "rail")).toBe("A");
  });

  it("hides every region under a takeover, and brings a hidden claim back when it ends", async () => {
    const screen = new Screen(host);
    const takeover = claim({
      override_id: "ov_11",
      role: "full",
      rank: 100,
      content: {
        title: "Please leave the hall",
        body: "Follow the exit signs.",
        level: "emergency",
      },
      expires_at: iso(T0 + 8000),
    });
    screen.draw(state({ claim: claim({ hidden: true }) }, takeover));
    screen.start();
    expect(screen.root.dataset.takeover).toBe("");
    expect(text(screen, "_full")).toContain("Please leave the hall");
    expect(text(screen, "rail")).not.toContain("Dinner");
    await vi.advanceTimersByTimeAsync(3000);
    expect(screen.root.dataset.takeover).toBeUndefined();
    expect(text(screen, "_full")).toBe("");
    expect(text(screen, "rail")).toContain("Dinner");
    screen.stop();
  });

  it("names a takeover that keeps the ticker running, so the ticker stays drawn (#780)", () => {
    const screen = new Screen(host);
    const raffle = claim({
      override_id: "ov_14",
      role: "full",
      content: { title: "The raffle at 21", body: "", level: "info" },
      keep_ticker: true,
    });
    screen.draw(state({}, raffle));
    expect(screen.root.dataset.takeover).toBe("ticker");
    screen.draw(state({}, { ...raffle, keep_ticker: undefined }));
    expect(screen.root.dataset.takeover).toBe("");
  });

  it("draws an overlay band on top without hiding anything", () => {
    const screen = new Screen(host);
    const band = claim({
      override_id: "ov_20",
      role: "overlay",
      template: "match_called",
      content: { label: "Match 7", game_name: "Demo Game", teams: [] },
    });
    screen.draw(state({}, null, band));
    expect(screen.root.dataset.takeover).toBeUndefined();
    expect(typeIn(screen, "_overlay")).toContain("lanstage-widget--match_called");
    expect(text(screen, "rail")).toBe("A");
  });

  it("uses the theme's template for a claim, named as its type", () => {
    const screen = new Screen(host);
    const tree = [
      { element: "p", attrs: {}, children: [{ text: "Themed: " }, { field: "title" }] },
    ];
    const s = state({ claim: claim() });
    s.theme = { ...s.theme, templates: [{ name: "announcement", widget: "announcement", tree }] };
    screen.draw(s);
    expect(text(screen, "rail")).toBe("Themed: Dinner is served");
  });
});
