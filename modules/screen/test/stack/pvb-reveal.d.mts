// Types for pvb-reveal.mjs, which runs as plain JavaScript inside the stack's containers.
/** Each frame's view: its layout, its hand (the state it draws), what it draws. */
export const PVB_REVEAL: Record<string, [string, <S>(s: S) => S, string]>;
