// Types for screen-size.mjs, which runs as plain JavaScript in the screenshot run.
export interface Window {
  width: number;
  height: number;
}
export function sixteenByNine(viewport: Window): boolean;
export function screenSizeProblem(path: string, viewport: Window): string | null;
