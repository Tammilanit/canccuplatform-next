// Types for pvb-tourney.mjs, which runs as plain JavaScript inside the stack's containers.
import type { Page } from "playwright-core";

type Hand = <S extends { regions: unknown[] }>(s: S) => S;
/** Each frame's view: its layout, its hand, the phase it draws. */
export const PVB_TOURNEY: Record<string, [string, Hand, string]>;
export const PVB_TOURNEY_DRAWN: Record<string, string>;
export const PVB_TOURNEY_CHECKS: Record<string, (page: Page) => Promise<void>>;
