// @vitest-environment happy-dom
/**
 * An announcement's beat (contracts/screen.md, Announcements by level, #780; D10, D11): counted
 * from `starts_at`, so a reload lands in the same beat; nothing moves at `none` (and so under
 * reduced motion); an edit restarts nothing; a withdrawn full screen gives the screen back at once.
 */
import { afterEach, describe, expect, it } from "vitest";
import { animateAnnouncements, beatAt, FirstShown, postedText } from "../src/announce-motion.js";
import type { ClaimState } from "../src/claims.js";
import type { Level } from "../src/motion.js";
import { Screen } from "../src/screen.js";
import type { Region } from "../src/state.js";
import { drawWidget } from "../src/widget.js";
import { screenState } from "./fake.js";

const T0 = Date.parse("2026-03-14T19:30:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const at = (s: number) => T0 + s * 1000;

describe("the beat clock", () => {
  it("enters, re-emphasises every 25 s and brings the second line 12 s into each 30 s", () => {
    expect(beatAt(T0, at(0.5))).toEqual({ entering: true, reemphasis: false, secondBeat: false });
    expect(beatAt(T0, at(25.2))).toEqual({ entering: false, reemphasis: true, secondBeat: false });
    expect(beatAt(T0, at(43))).toEqual({ entering: false, reemphasis: false, secondBeat: true });
    expect(beatAt(T0, at(60))).toEqual({ entering: false, reemphasis: false, secondBeat: false });
    // A device a little behind the server's start enters too.
    expect(beatAt(T0, at(-0.3)).entering).toBe(true);
  });

  it("answers the same after a reload: it reads only the start and the time", () => {
    for (const s of [0.5, 25.2, 43, 60, 312.4])
      expect(beatAt(T0, at(s))).toEqual(beatAt(T0, at(s)));
  });

  it("says how long ago it was posted", () => {
    expect(postedText(20_000)).toBe("Posted just now");
    expect(postedText(3 * 60_000 + 5_000)).toBe("Posted 3 min ago");
    expect(postedText(65 * 60_000)).toBe("Posted 1 h 5 min ago");
  });
});

/** A claimed card in a region of the given role, as the screen draws it. */
function mount(level: string, region = "_full", more: Record<string, unknown> = {}) {
  const root = document.createElement("main");
  const section = document.createElement("section");
  section.className = `lanstage-region lanstage-region--${region}`;
  const box = drawWidget("announcement", null, {
    title: "Pizza is here", body: "Order 7", level, starts_at: iso(T0), expires_at: iso(at(180)),
    second_line: "Collect at the café", qr: null, ...more,
  }, null); // prettier-ignore
  box.classList.add("lanstage-is-claim");
  section.append(box);
  root.append(section);
  return { root, box };
}
const has = (box: HTMLElement, cls: string) => box.classList.contains(`lanstage-ann--${cls}`);
const particles = (box: HTMLElement) =>
  box.querySelectorAll(".lanstage-widget__ambient > i").length;

describe("an announcement's motion on the screen", () => {
  it("breaks Important in, dims the rest, and keeps a full screen alive", () => {
    const { root, box } = mount("important");
    animateAnnouncements(root, at(0.5), "party");
    expect(has(box, "entering")).toBe(true);
    expect(root.dataset.breakin).toBe("");
    expect(has(box, "alive")).toBe(true);
    expect(particles(box)).toBe(26);
    animateAnnouncements(root, at(25.2), "party");
    expect(has(box, "entering")).toBe(false);
    expect(root.dataset.breakin).toBeUndefined();
    expect(has(box, "reemphasis")).toBe(true);
    animateAnnouncements(root, at(43), "party");
    expect(has(box, "second")).toBe(true);
  });

  it("dims the rest for the break-in's one second only, while the entrance's glow runs on", () => {
    const { root, box } = mount("important");
    animateAnnouncements(root, at(0.9), "party");
    expect(root.dataset.breakin).toBe("");
    animateAnnouncements(root, at(1.5), "party");
    expect(root.dataset.breakin).toBeUndefined();
    expect(has(box, "entering")).toBe(true);
  });

  // #1613 (from #1615): a card first shown late counts its entrance from when it was shown; a
  // clock that then moves back must not leave that time ahead of it, holding the entrance and
  // the dimmed screen until the clock catches up.
  it("lets a late card's entrance end when the clock moves back, and dims nothing then", () => {
    const shown = new FirstShown();
    animateAnnouncements(document.createElement("main"), at(0), "party", shown);
    const { root, box } = mount("important");
    box.dataset.lanstageClaim = "ov_1";
    animateAnnouncements(root, at(60), "party", shown);
    expect(has(box, "entering")).toBe(true);
    animateAnnouncements(root, at(63), "party", shown);
    expect(has(box, "entering")).toBe(false);
    animateAnnouncements(root, at(30), "party", shown);
    animateAnnouncements(root, at(33), "party", shown);
    expect(has(box, "entering")).toBe(false);
    expect(root.dataset.breakin).toBeUndefined();
  });

  // #1644: a card already up at the page's first tick keeps that load identity when the clock
  // steps back, so it replays no entrance and dims nothing again.
  it("replays no entrance of a card shown at load when the clock moves back", () => {
    const shown = new FirstShown();
    const { root, box } = mount("important");
    box.dataset.lanstageClaim = "ov_1";
    animateAnnouncements(root, at(100), "party", shown);
    expect(has(box, "entering")).toBe(false);
    for (const s of [90, 91]) {
      animateAnnouncements(root, at(s), "party", shown);
      expect(has(box, "entering"), `at ${String(s)} s`).toBe(false);
      expect(root.dataset.breakin, `at ${String(s)} s`).toBeUndefined();
    }
  });

  it("moves nothing at `none`: no motion class, no particles, the second line kept in place", () => {
    const { root, box } = mount("important");
    for (const s of [0.5, 25.2, 43]) {
      animateAnnouncements(root, at(s), "none");
      for (const cls of ["entering", "reemphasis", "second", "alive"])
        expect(has(box, cls)).toBe(false);
    }
    expect(box.querySelector(".lanstage-widget__ambient")).toBeNull();
    expect(root.dataset.breakin).toBeUndefined();
    expect(box.querySelector(".lanstage-widget__second")?.textContent).toBe("Collect at the café");
  });

  it("keeps the living details current at every level, `none` too", () => {
    const { root, box } = mount("important");
    animateAnnouncements(root, at(150), "none");
    expect(box.querySelector(".lanstage-widget__posted")?.textContent).toBe("Posted 2 min ago");
    // No time left (#1183): the card's own time on screen read as the news's.
    expect(box.textContent).not.toMatch(/\bleft\b|Ending/);
  });

  it("draws no particles at `calm`, and keeps only a full Info or Important alive", () => {
    const calm = mount("info");
    animateAnnouncements(calm.root, at(0.5), "calm");
    expect(has(calm.box, "entering")).toBe(true);
    expect(calm.root.dataset.breakin).toBeUndefined();
    // The drifting ground stays, at half pace; the particles do not.
    expect(calm.box.querySelector(".lanstage-widget__ambient")).not.toBeNull();
    expect(particles(calm.box)).toBe(0);
    for (const [level, region] of [["important", "hero"], ["urgent", "_full"], ["emergency", "_full"]]) {
      const { root, box } = mount(level as string, region);
      animateAnnouncements(root, at(43), "party");
      expect(has(box, "alive"), `${String(level)} in ${String(region)}`).toBe(false);
      expect(particles(box)).toBe(0);
    }
  }); // prettier-ignore
});

describe("a full-screen claim, drawn by the screen", () => {
  let shift = 0;
  const host = { serverNow: () => at(30) + shift, reducedMotion: () => false };
  afterEach(() => {
    shift = 0;
  });

  const region = (id: string, claim: unknown = null): Region => ({
    id, role: id === "_full" ? "full" : id, area: { column: 1, row: 1, columns: 12, rows: 12 },
    layer: id === "_full" ? 10 : 0, rotation: "sequence", order: [], cycle_started_at: iso(T0),
    idle: "blank", idle_view: null, widgets: [], claim,
  }); // prettier-ignore
  const full: ClaimState = {
    override_id: "ov_1", hidden: false, role: "full", rank: 80, template: "announcement",
    content: { title: "The raffle at 21", body: "Tickets at the info desk", level: "info" },
    steps: null, sound: null, on_end: "resume", starts_at: iso(T0), ends_at: null,
    expires_at: iso(at(300)), keep_ticker: true,
  }; // prettier-ignore
  const state = (claim: unknown, level: Level) =>
    screenState({
      layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
      regions: [region("ticker"), region("_full", claim)],
      display: { motion: "lively", motion_level: level, drift: false },
    });

  it("gives the screen back at once, with no exit animation holding the takeover", () => {
    const screen = new Screen(host);
    screen.draw(state(full, "party"));
    expect(screen.root.dataset.takeover).toBe("ticker");
    screen.draw(state(null, "party"));
    expect(screen.root.dataset.takeover).toBeUndefined();
    expect(screen.root.dataset.breakin).toBeUndefined();
  });

  /** Every class list `box` had while `run` ran, the last one too: a class dropped for a moment shows. */
  const classesThrough = (box: HTMLElement, run: () => void): string[] => {
    const seen = new MutationObserver(() => undefined);
    seen.observe(box, { attributes: true, attributeFilter: ["class"], attributeOldValue: true });
    run();
    const lists = seen.takeRecords().map((r) => r.oldValue ?? "");
    seen.disconnect();
    return [...lists, box.className];
  };
  const box = (screen: Screen) =>
    screen.root.querySelector<HTMLElement>(".lanstage-widget--announcement.lanstage-is-claim");
  // The server gives the card its start in its content too (contracts/screen.md).
  const claim = { ...full, content: { ...full.content, starts_at: full.starts_at } };
  /** An edit: new words for the same claim, the same start (screen.ts, redraw in place). */
  const edited = (body: string) =>
    state({ ...claim, content: { ...claim.content, body } }, "lively");

  it("restarts nothing on a redraw in place: the phase, the breath and the ground run on", () => {
    const screen = new Screen(host);
    shift = at(0.5) - at(30);
    screen.draw(state(claim, "lively"));
    const first = box(screen) as HTMLElement;
    const phase = first.style.getPropertyValue("--lanstage-ann-since");
    expect(phase).toBe("0.5s");
    const ground = first.querySelector(".lanstage-widget__ambient");
    expect(ground).not.toBeNull();
    shift = at(40) - at(30);
    const lists = classesThrough(first, () => screen.draw(edited("Tickets at the bar")));
    expect(box(screen)).toBe(first);
    expect(first.textContent).toContain("Tickets at the bar");
    // The frame breathes on: its class is never gone, so its animation never starts over.
    for (const list of lists) expect(list).toContain("lanstage-ann--alive");
    expect(has(first, "entering")).toBe(false);
    expect(first.style.getPropertyValue("--lanstage-ann-since")).toBe(phase);
    // The drifting ground and its particles are the ones drawn first, at the phase they were given.
    expect(first.querySelector(".lanstage-widget__ambient")).toBe(ground);
    expect(particles(first)).toBe(14 + 12);
    const dot = first.querySelector<HTMLElement>(".lanstage-widget__ambient > i");
    expect(dot?.style.animationDelay).toBe("-0.5s");
  });

  it("lets an entrance edited in its first 2 s run on, neither again nor cut short", () => {
    const screen = new Screen(host);
    shift = at(0.5) - at(30);
    screen.draw(state(claim, "lively"));
    const first = box(screen) as HTMLElement;
    expect(has(first, "entering")).toBe(true);
    shift = at(0.8) - at(30);
    const lists = classesThrough(first, () => screen.draw(edited("Tickets at the bar")));
    expect(box(screen)).toBe(first);
    for (const list of lists) expect(list).toContain("lanstage-ann--entering");
  });
});
