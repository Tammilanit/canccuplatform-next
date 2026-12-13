// Types for handed-extra.mjs, which runs as plain JavaScript inside the stack's containers.
import type { Page } from "playwright-core";

/** Each handed view's check, called as screens.mjs calls it: with the theme second. */
export const EXTRA_CHECKS: Record<string, (page: Page, theme?: string) => Promise<void>>;
