// Types for guard-pages.mjs, as the guard's pages browser test reads it (player-guard-pages.browser.test.ts).
import type { Page } from "playwright-core";

type Problem = { check: string; box: string; name: string; element: string; detail: string };
type Paged = { box: string; page: number; pages: number };

export const PAGE_MS: number;
export function shiftableClock(): void;
export function pagedBoxes(): Paged[];
export function shiftPage(page: Page): Promise<void>;
export function unshift(page: Page): Promise<void>;
export function onPage<P extends Problem>(p: P, shown: Paged[]): P;
export function laterPageProblems(
  page: Page,
  first: Problem[],
  how: {
    turn: (page: Page) => Promise<void>;
    settle: (page: Page) => Promise<void>;
    check: (page: Page) => Promise<Problem[]>;
  },
): Promise<Problem[]>;
