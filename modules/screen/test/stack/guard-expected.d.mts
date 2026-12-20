// Types for guard-expected.mjs, which runs as plain JavaScript in the screenshot run.
export interface Expected {
  theme: string;
  check: string | RegExp;
  box?: RegExp;
  view?: RegExp;
  size?: [number, number][];
  strict?: boolean;
  issue: string;
  why: string;
}
export const EXPECTED: Expected[];
export function expectedOf(
  theme: string,
  size: [number, number],
  view: string,
  problems: { check: string; box: string }[],
): { open: { check: string; box: string }[]; hit: Expected[] };
export function coveringOf(
  theme: string,
  size: [number, number],
  view: string,
  entries?: Expected[],
): Expected[];
export function unneeded(
  themes: string[],
  seen: Set<Expected>,
  unjudged: Set<Expected>,
  entries?: Expected[],
): Expected[];
