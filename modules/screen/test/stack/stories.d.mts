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
