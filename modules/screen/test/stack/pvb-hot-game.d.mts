// Types for pvb-hot-game.mjs, which runs as plain JavaScript inside the stack's containers.
/** Each frame's view: its layout and its hand (the state it draws). */
export const PVB_HOT: Record<string, [string, <S>(s: S) => S]>;
export const PVB_HOT_DRAWN: Record<string, string>;
export const PVB_HOT_CHECKS: Record<string, (page: unknown) => Promise<void>>;
export const PVB_HOT_WIDE: [string, [number, number], string][];
