// Types for handed-tourney.mjs, which runs as plain JavaScript inside the stack's containers.
import type { Page } from "playwright-core";

interface Region {
  role?: string | null;
  area: { column: number; row: number; columns: number; rows: number };
  claim: unknown;
  widgets: { widget: string; view?: unknown }[];
}
export const TOURNEY_VIEWS: string[];
type Own = Record<string, unknown>;
export function withTourney(
  view: string,
  edit?: (own: Own) => Own,
  phase?: string,
): <S extends { regions: Region[] }>(s: S) => S;
/** The cascade frame's names, the 32-character nick among them. */
export const LOBBY_NICKS: string[];
export function lobbyMissing(n: number): (own: Own) => Own;
export function noCutText(page: Page): Promise<void>;
/** What the stage's body draws past its foot: each part's class and how many px. Runs in the page. */
export function pastFoot(body: Element): string[];
/** `what` taller than its stage when the body under `scope` draws past its foot (pastFoot). */
export function tallBody(page: Page, scope: string, what: string): Promise<string[]>;
/** Each phase view's check, called as screens.mjs calls it: with the theme second. */
export const TOURNEY_CHECKS: Record<string, (page: Page, theme?: string) => Promise<void>>;
