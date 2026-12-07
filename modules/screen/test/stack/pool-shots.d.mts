// Types for pool-shots.mjs, as the compose test reads it (compose-pool-share.test.ts).
export type PoolBox = [
  id: string,
  role: string | null,
  area: { column: number; row: number; columns: number; rows: number },
  types: string[],
];
export const POOL_BOXES: Record<3 | 4 | 8, PoolBox[]>;
export const POOL_HANDS: Record<string, (state: unknown) => unknown>;
export const POOL_DRAWN: Record<string, string>;
export const ALL_DASHBOARD_HANDS: Record<string, (state: unknown) => unknown>;
