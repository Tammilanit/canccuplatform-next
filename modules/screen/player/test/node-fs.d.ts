// The one Node call the player's tests make, to read a stylesheet (screen-css.test.ts): the player
// is browser code, so its tsconfig carries no Node types, and Vitest empties a `.css?raw` import.
declare module "node:fs" {
  export function readFileSync(path: URL, encoding: "utf8"): string;
}
