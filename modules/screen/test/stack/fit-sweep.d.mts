// Types for fit-sweep.mjs, which the guard group runs as plain JavaScript.
type State = { regions: { id: string; [field: string]: unknown }[]; [field: string]: unknown };
type Entry = { widget: string; view: Record<string, unknown>; [field: string]: unknown };
type View = [name: string, hand: (s: State) => State, drawn: string];

export const FIT_COUNTS: number[];
export const NICK: string;
export const FIT_TYPES: string[];
export const FIT_BOXES: { dashboard: string[]; pulse: string[] };
export function fitEntry(type: string, n: number, first?: string): Entry;
export function holding(s: State, held: Record<string, Entry>): State;
export function fitViews(layout: "dashboard" | "pulse", base?: (s: State) => State): View[];
export function presetView(base?: (s: State) => State): View;
