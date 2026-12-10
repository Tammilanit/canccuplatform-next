// Types for handed-tourney.mjs, which runs as plain JavaScript inside the stack's containers.
import type { Page } from "playwright-core";

interface Region {
  role?: string | null;
  area: { column: number; row: number; columns: number; rows: number };
  claim: unknown;
  widgets: { widget: string; view?: unknown }[];
}
export const TOURNEY_VIEWS: string[];
export function withTourney(view: string): <S extends { regions: Region[] }>(s: S) => S;
export function noCutText(page: Page): Promise<void>;
