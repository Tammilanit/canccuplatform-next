// Types for living-moments.mjs, which runs as plain JavaScript inside the stack's containers; only
// what the TypeScript tests use.

/** The state the strip hands the page: the moment's claims (`living-food`, `living-result`). */
export function withMoments(view: string): <S>(s: S) => S;

/** Each strip frame's time, in ms from the strip's first stage. */
export const MOMENTS_FRAMES_MS: Record<string, number[]>;

/** Why a strip frame due `ms` in can no longer be shot at `now`, or null. */
export function frameLate(name: string, ms: number, start: number, now: number): string | null;
