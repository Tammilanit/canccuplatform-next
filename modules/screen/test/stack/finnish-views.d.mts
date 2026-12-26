export type FinnishView = [
  theme: string,
  view: string,
  size: [number, number],
  how: "pulse" | "layout" | "ambient" | "handed" | "food" | "announce" | "pairing",
  layout?: string,
];
export const FINNISH_VIEWS: FinnishView[];
export function finnishName(name: string): string;
