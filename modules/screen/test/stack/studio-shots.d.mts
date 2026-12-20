// Types for studio-shots.mjs, which runs as plain JavaScript in the screenshot run.
import type { storiesOff } from "./stories.mjs";

export function studioShots(run: {
  browser: unknown;
  demo: Parameters<typeof storiesOff>[0] & Record<string, unknown>;
  at: (path: string) => string;
  cookieOn: (pair: string) => unknown;
  shot: (name: string, path: string, viewport: unknown, o?: unknown) => Promise<unknown>;
}): Promise<void>;
