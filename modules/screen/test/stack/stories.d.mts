// Types for stories.mjs, which runs as plain JavaScript in the screenshot run.
interface Demo {
  call(
    method: string,
    path: string,
    o?: { body?: unknown },
  ): Promise<{ status: number; body: unknown }>;
}
export function storiesOff(demo: Demo): Promise<() => Promise<void>>;
export function holdStoriesOff(
  demo: Demo,
  fail: (what: string) => void,
): Promise<() => Promise<void>>;
export function storiesHeld(want: (group: string) => boolean): boolean;
export function roundOf<
  M extends { rule_id?: string | null; origin?: string; source?: { ref?: string } | null },
>(
  body: { moments?: M[] } | null | undefined,
  key: string,
  source: string | undefined,
): M | undefined;
export function airForRound(
  moments: (
    method: string,
    path: string,
    body?: unknown,
  ) => Promise<{ status: number; body: unknown }>,
  clear: () => Promise<void>,
): Promise<void>;
export function airedRound(o: {
  moments: (
    method: string,
    path: string,
    body?: unknown,
  ) => Promise<{ status: number; body: unknown }>;
  clear: () => Promise<void>;
  fire: () => Promise<string>;
  onAir: (run: string) => Promise<void>;
  stop: (run: string) => Promise<void>;
}): Promise<string>;
