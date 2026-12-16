// #919's widgets (docs/design/widgets.md), handed to the main zone's Pulse as screens.mjs hands its
// other views: a milestone's card holding the rail at the party level and at the quiet calm one, a
// new photo popping over the hero, and the "starts in" chip inside the hero in its last minutes.
// Their empty state is the frame without them: a box with nothing to cheer skips the card, and a
// chip with nothing ahead is not drawn (test/player-pops.test.ts).
import { TILES, claim } from "./handed.mjs";

const inMs = (ms) => new Date(Date.now() + ms).toISOString();
const entry = (widget, view) => ({
  widget,
  template: null,
  embed: null,
  dwell_seconds: 3600,
  stale_after_seconds: null,
  view: { qr: null, stale: false, empty: false, ...view },
});

export const POP_VIEWS = [
  "milestone-party",
  "milestone-calm",
  "milestone-full",
  "photo-pop-over-hero",
  "next-chip",
];

/** The views whose rail a milestone holds, or covers full screen: no run of show to wait for. */
export const RAIL_HELD = ["milestone-party", "milestone-calm", "milestone-full"];

/** What each view draws before its shot (screens.mjs waits for it, as for NEW_VIEWS). */
export const POP_DRAWN = {
  "milestone-party": ".canccu-region--rail > .canccu-widget--milestone .canccu-widget__big",
  "milestone-calm": ".canccu-region--rail > .canccu-widget--milestone .canccu-widget__big",
  "milestone-full": ".canccu-region--_full > .canccu-widget--milestone .canccu-widget__fx canvas",
  "photo-pop-over-hero": ".canccu-region--hero > .canccu-widget--photo_pop img",
  "next-chip":
    ".canccu-region--hero > .canccu-region__chip:not([hidden]) .canccu-widget__chip-time",
};

// The card as the server composes it (src/compose/milestones.ts), reached a moment ago.
const MILESTONE = {
  kind: "hours",
  value: 1000,
  value_text: "1,000",
  label: "hours played",
  text: "1,000 hours played",
  // In its box after the full screen's minute (r5-04): two minutes in, its line and its bar as
  // src/compose/milestone-full.ts (milestoneBox) sends them, the bar draining to the 5 minutes.
  reached_at: inMs(-120_000),
  reached_text: "reached 23:29 · since the doors",
  drain: { at: inMs(180_000), end: inMs(420_000), stage: "hold" },
};

// A newly reached mark's full screen first (#1184, frame r5-03), as milestone-full.ts builds it:
// 20 s into its minute, at the lively level, the ticker kept.
const MILESTONE_FULL = {
  ...MILESTONE,
  reached_at: inMs(-20_000),
  full: {
    kicker: "New record",
    label: "hours played together",
    reached_text: "since the doors opened Fri 16:00 · reached 23:31",
    tiles: [
      { value: "412 h", label: "Demo Game, the most" },
      { value: "212", label: "online now" },
      { value: "2,500 h", label: "the next mark" },
    ],
  },
  drain: { at: inMs(40_000), end: inMs(100_000) },
  fx: { kinds: "fireworks-confetti-sparkles", from: inMs(-20_000) },
};

/** A region with `extra` added; `turn`: it takes part, so its queue jump holds the box. */
function adding(r, extra, turn) {
  const widgets = [...r.widgets, extra];
  return {
    ...r,
    claim: null,
    widgets,
    ...(turn ? { order: [...r.order, widgets.length - 1] } : {}),
  };
}

export function withPops(view) {
  return (s) => {
    const hero = s.regions.find((r) => r.role === "hero");
    const next = hero?.idle_view?.view;
    if (next === undefined) throw new Error("the demo zone's hero has no next item");
    const level =
      view === "milestone-calm" ? "calm" : view === "milestone-party" ? "party" : "lively";
    const regions = s.regions.map((r) => {
      if (view === "milestone-full")
        return r.role === "full"
          ? { ...r, claim: { ...claim("full", "milestone", MILESTONE_FULL), keep_ticker: true } }
          : r;
      if (view.startsWith("milestone") && r.role === "rail")
        return adding(r, entry("milestone", { ...MILESTONE, until: inMs(180_000) }), true);
      if (view === "photo-pop-over-hero" && r.role === "hero") {
        const pop = { ...TILES[3], until: inMs(600_000) };
        return adding(r, entry("photo_pop", pop), true);
      }
      if (view === "next-chip" && r.role === "hero") {
        // The hero on the photo wall, the chip over it counting the next item's last minutes.
        const wall = entry("photo", {
          ...TILES[0],
          featured: false,
          featured_until: null,
          tiles: TILES,
        });
        const chip = entry("next_chip", { label: next.label, target_at: inMs(240_000), starts_text: null, location: null }); // prettier-ignore
        return { ...r, claim: null, widgets: [wall, chip], order: [0] };
      }
      return r;
    });
    return { ...s, display: { ...s.display, motion_level: level }, regions };
  };
}
