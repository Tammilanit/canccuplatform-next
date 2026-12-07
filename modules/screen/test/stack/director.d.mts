// Types for director.mjs, which runs as plain JavaScript in the screenshot run.
/** "Today in numbers" as the server composes it at wind-down, on the event's day at `nowMs`. */
export function todayView(timeZone: string, nowMs: number): Record<string, unknown>;
