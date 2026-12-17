/** A zone's version (contracts/screen.md, Composed state): the hash of what its screens draw from. */
import { createHash } from "node:crypto";
import type { Override } from "./claims.js";
import { NO_DISPLAY } from "./display.js";
import type { Display } from "./display.js";
import type { Orientation } from "../push/store.js";
import type { ZoneView } from "./zone-claims.js";
import type { ZoneScene } from "./scenes.js";
import type { Play } from "../moments-sound.js";
import type { ZoneRow } from "./state.js";
import type { ZoneFacts } from "./widgets.js";

export interface FingerprintInput {
  zone: ZoneRow;
  windowLayoutId: string | null;
  theme: { revision: number; layouts: unknown[] };
  facts: ZoneFacts;
  tickerAppearance?: string;
  /** The ticker's speed setting (#779), which reaches the screens only in the state. */
  tickerSpeed?: number;
  /** Holds the `burn_in_drift` setting and the energy level, which no other input carries. */
  display?: Display;
  /** The overrides active on the zone now: one that ends changes the inputs, so it is drawn away. */
  claims?: readonly Override[];
  /** The pinned bundle: a pin change moves the version, so streams send the new `bundle`. */
  bundle?: string | null;
  /** Moves with the event's count of screens, which no other input carries. */
  showName?: boolean;
  /** The cards' and the tint's art read (compose/stage.ts): a cover read only later moves it. */
  art?: readonly string[];
  /** Moments' sound: each new one is a new version, so every screen of the zone gets it. */
  play?: Play | null;
  /** The zone's scene: its layout and hero features are in no other input. */
  scene?: ZoneScene | null;
  /** Moments' preload: a new video is a new version, so the screens fetch it ahead. */
  prefetch?: readonly string[];
  /** The header's schedule chips (#1088): they appear and change their words by the clock alone. */
  chips?: readonly unknown[];
  /** The Food box's view (#1122): an order runs late or leaves by the clock alone. */
  food?: Record<string, unknown> | null;
  /** The zone as placed, for what the clock decides at the build (drawnOf). */
  views?: Record<Orientation, ZoneView>;
}

/**
 * What the clock decides at the build, which hashing the inputs leaves out (#1252, #1269): each
 * region's place, its claim as drawn and each box's timed bar. A timed stage (a takeover arc's
 * turn, the hot phase's first minute, the reveal's winner frame and full-bleed run, a milestone's
 * full screen) turns a claim's role, its kept header and ticker, its content or its bar, so every
 * one moves the version here without a line of its own. A claim's `starts_at` and an aside's view
 * stay out: both come from inputs hashed already, and the tournament stamps a session without a
 * start with the build's time, which would move the version at every build.
 */
function drawnOf(views: Record<Orientation, ZoneView>): unknown {
  return Object.values(views).map((v) => ({
    layout: v.layout.id,
    placed: v.placed,
    unplaced: v.unplaced,
    hidden: v.hidden,
    regions: v.regions.map((r) => {
      const claim = r.claim === null ? null : { ...r.claim, starts_at: null, aside: r.claim.aside?.widget }; // prettier-ignore
      return { id: r.id, role: r.role, area: r.area, layer: r.layer, claim, holds: r.widgets.map((w) => w.view.drain ?? null) }; // prettier-ignore
    }),
  }));
}

/**
 * What a zone's screens draw is a function of these inputs, the time and the screen's
 * orientation. Hashing the inputs rather than the output keeps time (the clock, cycles, shuffled
 * orders) and orientation out, so landscape and portrait screens of one zone share one version
 * and only an edit or a source's change moves it.
 */
export function zoneFingerprint(input: FingerprintInput): string {
  const stable = {
    zone: input.zone,
    window: input.windowLayoutId,
    theme: input.theme,
    facts: { ...input.facts, now: null },
    ticker: input.tickerAppearance ?? "default",
    tickerSpeed: input.tickerSpeed ?? null,
    display: input.display ?? NO_DISPLAY,
    claims: input.claims ?? [],
    bundle: input.bundle ?? null,
    show_name: input.showName ?? true,
    art: input.art ?? [],
    play: input.play ?? null,
    scene: input.scene ?? null,
    // Absent while empty, so a zone's version stays as it was before the preload existed.
    ...(input.prefetch === undefined || input.prefetch.length === 0
      ? {}
      : { prefetch: input.prefetch }),
    // Absent while none is due, as the preload, so a zone's version stays as it was before.
    ...(input.chips === undefined || input.chips.length === 0 ? {} : { chips: input.chips }),
    ...(input.food == null ? {} : { food: input.food }),
    ...(input.views === undefined ? {} : { drawn: drawnOf(input.views) }),
  };
  return createHash("sha256").update(JSON.stringify(stable)).digest("base64url");
}
