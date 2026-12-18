/**
 * Relative colours (`oklch(from …)`, Chromium 119) only inside an `@supports` that tests them
 * (#1256): with a `var()` in it, a declaration the browser cannot read is not dropped at parse
 * time but turns the property to its initial value, so on Chromium 111–118 the Playing now count's
 * dark backing went transparent instead of keeping the line before it.
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SRC = new URL("../player/src/", import.meta.url);

/** Each `oklch(from` in `css` that no enclosing `@supports (… from …)` guards, by line. */
function unguarded(css: string): number[] {
  const out: number[] = [];
  const stack: string[] = [];
  let prelude = "";
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (css.startsWith("/*", i)) {
      i = css.indexOf("*/", i + 2) + 1;
      continue;
    }
    if (ch === "{") {
      stack.push(prelude.trim());
      prelude = "";
    } else if (ch === "}") {
      stack.pop();
      prelude = "";
    } else if (ch === ";") prelude = "";
    else prelude += ch ?? "";
    if (
      css.startsWith("oklch(from", i) &&
      !prelude.trim().startsWith("@supports") &&
      !stack.some((p) => p.startsWith("@supports") && p.includes("from"))
    )
      out.push(css.slice(0, i).split("\n").length);
  }
  return out;
}

describe("relative colours in the player's CSS", () => {
  for (const file of readdirSync(SRC).filter((f) => f.endsWith(".css")))
    it(`${file} keeps each behind an @supports`, () => {
      expect(unguarded(readFileSync(new URL(file, SRC), "utf8"))).toEqual([]);
    });
});
