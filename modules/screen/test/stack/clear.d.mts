// Types for clear.mjs, which runs as plain JavaScript inside the stack's containers.
interface Extent {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export function overlapping(rect: Extent, others: Extent[]): number[];
export function emptiestBand(panel: Extent, parts: Extent[]): number;
interface ElementFacts {
  extent: Extent;
  classes: string[];
  inArt: boolean;
  inFx: boolean;
  hidden: boolean;
  leaf: boolean;
  text: boolean;
  mask: string;
}
export function drawnShare(mask: string): number;
export function drawnParts(elements: ElementFacts[]): Extent[];
export function cutText(
  box: Extent,
  texts: {
    name: string;
    extent: Extent;
    scrollHeight: number;
    clientHeight: number;
    fontSize: number;
  }[],
): string[];
export function panelFilled(page: import("playwright-core").Page): Promise<void>;
export const FILL_FACTS: { lists: string; rows: string; numbers: string };
export function fillLimit(box: {
  list: boolean;
  rows: number;
  numbers: boolean;
  portrait: boolean;
}): number;
/** Each view's check, run once it has drawn. */
export const CLEAR_CHECKS: Record<string, (page: import("playwright-core").Page) => Promise<void>>;
interface StatFacts {
  name: string;
  big: Extent | null;
  peak: Extent | null;
  mark: Extent | null;
}
export function rightNowMisses(box: Extent, stats: StatFacts[]): string[];
