/** The Studio serves only the files it lists, so a page script's import that is not listed is a
 * 404 in the browser and the whole script stops (#1603: studio-zone-ask.js). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STATIC_TYPES } from "../src/studio/static-files.js";

const STATIC = join(import.meta.dirname, "../static");

describe("the Studio's static files", () => {
  it("serves every file a served script imports", () => {
    const missing: string[] = [];
    for (const name of Object.keys(STATIC_TYPES).filter((n) => n.endsWith(".js"))) {
      const source = readFileSync(join(STATIC, name), "utf8");
      for (const [, file] of source.matchAll(/\bfrom\s+["']\.\/([^"']+)["']/g)) {
        if (file !== undefined && !(file in STATIC_TYPES)) missing.push(`${name} → ${file}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
