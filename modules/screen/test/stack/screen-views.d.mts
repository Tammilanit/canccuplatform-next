// Types for screen-views.mjs, which runs as plain JavaScript in the screenshot run.
export const THEMES: string[];
export const WIDE_VIEWS: Record<string, [string, [number, number], string?][]>;
export function nameOf(theme: string, view: string, size: [number, number]): string;
export function chosen(o?: {
  themes?: string[];
  strips?: boolean;
  book?: boolean;
  shots?: string[] | null;
  part?: [number, number] | null;
}): string[];
export function planned(): string[];
export function attemptOf(name: string): string;
