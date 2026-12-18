// Types for reveal-fixtures.mjs, which runs as plain JavaScript in the screenshot run.
export const DUEL_SESSION: Record<string, unknown>;
/** A finished solo final's winner: its cup points and its score together. */
export const WINNER_FINAL: Record<string, unknown>;
/** The reveal's own section with one frame of `kind` over the whole stage. */
export function bleedOwn(kind: string, own: unknown): unknown;
