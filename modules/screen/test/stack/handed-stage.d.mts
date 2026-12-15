// Types for handed-stage.mjs, which runs as plain JavaScript inside the stack's containers; only
// what the TypeScript tests use.

/** The hero's countdown 4 m 50 s before its item, at `level` and `pack` (the 5-minute spotlight). */
export function withMotion(level: string, pack: string): <S>(s: S) => S;
