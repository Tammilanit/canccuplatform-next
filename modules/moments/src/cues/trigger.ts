/** What sounds a cue (a moment's start, a photo, a story step) and what it decides (service.ts). */
import type { Effect } from "./catalog.js";

export interface CueTrigger {
  cue: string;
  /** Empty: every zone Moments knows. */
  zones: string[];
  /** The appearance (a moment, a photo): it sounds once. */
  key: string;
  source: string | null;
  starts_at?: string | null;
  /** A story's run: its flood source, whatever the cue (fix 7). */
  flood?: string | null;
}

/** What a zone decided, for a story's own cap (SO2). */
export interface ZoneOutcome {
  zone: string;
  outcome: string;
}

export interface Picture {
  name: Effect;
  hold_seconds: number;
  fade_seconds: number;
}
