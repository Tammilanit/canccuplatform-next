// Types for pvb-reveal.mjs, which runs as plain JavaScript inside the stack's containers.
/** Each frame's view: its layout, its hand (the state it draws), what it draws. */
export const PVB_REVEAL: Record<string, [string, <S>(s: S) => S, string]>;
/** A reveal's own section as the tournament's full-screen claim over a state's `_full` region. */
export function hand(session: unknown, own: unknown): <S>(s: S) => S;
/** The reveal frames' fit check: throws when text is cut or the frame is taller than its stage. */
export function revealFits(page: import("playwright-core").Page): Promise<void>;
