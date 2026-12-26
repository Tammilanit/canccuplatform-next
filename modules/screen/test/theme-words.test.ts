import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import EN from "../src/i18n/en.json" with { type: "json" };

const THEMES = fileURLToPath(new URL("../../../events/demo/themes/", import.meta.url));

/** Every `{{say.<key>}}` of the presets' templates, as `theme/file: key`. */
function sayFields(): string[] {
  return readdirSync(THEMES).flatMap((theme) => {
    let files: string[];
    try {
      files = readdirSync(join(THEMES, theme, "templates"));
    } catch {
      return [];
    }
    return files.flatMap((file) =>
      [
        ...readFileSync(join(THEMES, theme, "templates", file), "utf8").matchAll(
          /\{\{say\.([\w.]+)\}\}/g,
        ),
      ].map((m) => `${theme}/${file}: ${m[1] ?? ""}`),
    );
  });
}

// The presets' fixed words read Screen's catalog (contracts/theming.md, Widget templates, #1606):
// a key the catalog lacks would draw nothing.
describe("the theme presets' words", () => {
  it("name only keys Screen's catalog has", () => {
    const used = sayFields();
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((u) => !((u.split(": ")[1] ?? "") in EN))).toEqual([]);
  });

  it("write no fixed English word in a text node", () => {
    const words = readdirSync(THEMES).flatMap((theme) => {
      let files: string[] = [];
      try {
        files = readdirSync(join(THEMES, theme, "templates"));
      } catch {
        return [];
      }
      return files.flatMap((file) => {
        const text = readFileSync(join(THEMES, theme, "templates", file), "utf8")
          .replace(/\{\{![\s\S]*?\}\}/g, "")
          .replace(/\{\{[^}]*\}\}/g, "");
        return [...text.matchAll(/>([^<>]*[A-Za-z]{2,}[^<>]*)</g)].map(
          (m) => `${theme}/${file}: ${m[1]}`,
        );
      });
    });
    expect(words).toEqual([]);
  });
});
