// @vitest-environment happy-dom
/**
 * An announcement that shows late (#1587; contracts/screen.md, Announcements by level): a card
 * waiting under a takeover, or for its box, came out past its first 2 s and just appeared. A
 * running page plays its entrance, and Important's break-in, when it first shows it; a page that
 * loads with the card already up (a reload) does not replay it, nor does the card's return after a
 * later takeover.
 */
import { describe, expect, it } from "vitest";
import type { ClaimState } from "../src/claims.js";
import { Screen } from "../src/screen.js";
import type { Region } from "../src/state.js";
import { screenState } from "./fake.js";

const T0 = Date.parse("2026-03-14T19:30:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const at = (s: number) => T0 + s * 1000;

const region = (id: string, claim: unknown = null): Region => ({
  id, role: id === "_full" ? "full" : id, area: { column: 1, row: 1, columns: 12, rows: 12 },
  layer: id === "_full" ? 10 : 0, rotation: "sequence", order: [], cycle_started_at: iso(T0),
  idle: "blank", idle_view: null, widgets: [], claim,
}); // prettier-ignore
const card = (id: string, role: string, level: string, hidden = false): ClaimState => ({
  override_id: id, hidden, role, rank: 50, template: "announcement",
  content: { title: "Pizza is here", body: "Collect at the café", level, starts_at: iso(T0) },
  steps: null, sound: null, on_end: "resume", starts_at: iso(T0), ends_at: null,
  expires_at: iso(at(600)),
}); // prettier-ignore
/** The hero's card, and a takeover over it or none. */
const state = (hero: ClaimState | null, full: ClaimState | null = null) =>
  screenState({
    layout: { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } },
    regions: [region("hero", hero), region("_full", full)],
    display: { motion: "lively", motion_level: "lively", drift: false },
  });

function screenAt(s: number) {
  const clock = { now: at(s) };
  const screen = new Screen({ serverNow: () => clock.now, reducedMotion: () => false });
  const heroCard = () =>
    screen.root.querySelector<HTMLElement>(".lanstage-region--hero > .lanstage-widget--announcement"); // prettier-ignore
  const entering = () => heroCard()?.classList.contains("lanstage-ann--entering") ?? false;
  const go = (to: number) => {
    clock.now = at(to);
  };
  return { screen, heroCard, entering, go };
}

const TAKEOVER = card("ov_full", "full", "urgent");

describe("an announcement that shows late", () => {
  it("enters when the takeover over it ends, 30 s after it was sent", () => {
    const s = screenAt(20);
    s.screen.draw(state(card("ov_info", "hero", "info", true), TAKEOVER));
    expect(s.heroCard()).toBeNull();
    s.go(30);
    s.screen.draw(state(card("ov_info", "hero", "info")));
    expect(s.heroCard()).not.toBeNull();
    expect(s.entering()).toBe(true);
    // Its entrance is the usual 2 s, from when it came out.
    s.go(31.5);
    s.screen.tick();
    expect(s.entering()).toBe(true);
    s.go(32.5);
    s.screen.tick();
    expect(s.entering()).toBe(false);
  });

  it("breaks Important in once its box is free, dimming the rest for its second", () => {
    const s = screenAt(5);
    s.screen.draw(state(null));
    s.go(40);
    s.screen.draw(state(card("ov_important", "hero", "important")));
    expect(s.entering()).toBe(true);
    expect(s.screen.root.dataset.breakin).toBe("");
    s.go(41.2);
    s.screen.tick();
    expect(s.screen.root.dataset.breakin).toBeUndefined();
  });

  it("does not replay on a reload: a page that loads with the card up shows it at rest", () => {
    const s = screenAt(30);
    s.screen.draw(state(card("ov_important", "hero", "important")));
    expect(s.heroCard()).not.toBeNull();
    expect(s.entering()).toBe(false);
    expect(s.screen.root.dataset.breakin).toBeUndefined();
  });

  it("does not replay when it comes back after a later takeover", () => {
    const s = screenAt(0.5);
    s.screen.draw(state(card("ov_info", "hero", "info")));
    expect(s.entering()).toBe(true);
    s.go(20);
    s.screen.draw(state(card("ov_info", "hero", "info", true), TAKEOVER));
    s.go(50);
    s.screen.draw(state(card("ov_info", "hero", "info")));
    expect(s.heroCard()).not.toBeNull();
    expect(s.entering()).toBe(false);
  });
});
