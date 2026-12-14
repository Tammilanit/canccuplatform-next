// Types for announce-levels.mjs, which runs as plain JavaScript inside the stack's containers;
// only what the TypeScript tests use.

/** Each announcement view: its name, and its hand made for the moment `now` (ms). */
export const ANNOUNCE_VIEWS: { view: string; make: (now: number) => <S>(s: S) => S }[];
