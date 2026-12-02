/**
 * How the ticker looks and moves, from the event's settings (contracts/screen.md, Ticker and
 * Settings) and the zone's own pace (#922): its appearance, and its speed in pixels a second of a
 * 1080p screen, which the player scales to its own (#779). A zone's `ticker_speed` wins; else
 * `ticker_pixels_per_second` wins over the event's `ticker_speed` choice when it is set; a value
 * admin would refuse reads as the default, so a screen always moves.
 */
import type { Settings } from "../health.js";

const APPEARANCES = ["default", "high_contrast", "minimal", "broadcast"];
export const TICKER_SPEEDS = ["slow", "normal", "fast"] as const;
export type TickerSpeed = (typeof TICKER_SPEEDS)[number];
/**
 * The PO found 86 px a second slow at the step 5 demo (#779) and 180, the old `normal`, too fast
 * to read on the dev stack's screens (#922): `normal` is two thirds of that now.
 */
const SPEEDS: Record<TickerSpeed, number> = { slow: 80, normal: 120, fast: 180 };

export type TickerLook = {
  appearance: string;
  speed: number;
};

const isSpeed = (value: unknown): value is TickerSpeed =>
  typeof value === "string" && Object.hasOwn(SPEEDS, value);

export function tickerLook(
  settings: Pick<Settings, "get">,
  zoneSpeed: TickerSpeed | null = null,
): TickerLook {
  const appearance = settings.get("ticker_appearance", "default");
  const choice = settings.get("ticker_speed", "normal");
  const pixels = settings.get("ticker_pixels_per_second", 0);
  return {
    appearance:
      typeof appearance === "string" && APPEARANCES.includes(appearance) ? appearance : "default",
    speed: isSpeed(zoneSpeed)
      ? SPEEDS[zoneSpeed]
      : typeof pixels === "number" && Number.isInteger(pixels) && pixels > 0 && pixels <= 2000
        ? pixels
        : SPEEDS[isSpeed(choice) ? choice : "normal"],
  };
}
