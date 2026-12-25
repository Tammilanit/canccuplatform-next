// Types for handed-pops.mjs, which runs as plain JavaScript inside the stack's containers.
interface Region {
  role?: string | null;
  claim: unknown;
  widgets: { widget: string; view?: unknown }[];
}
export const POP_VIEWS: string[];
export const RAIL_HELD: string[];
export const POP_DRAWN: Record<string, string>;
export function withPops(view: string): <S extends { regions: Region[] }>(s: S) => S;
export const LONG_GAME_NAME: string;
