// Tests of the theme studio pack's build (#784): its contrast gate, the Advanced sheet's badge and
// the pages --render takes. Run: node --test docs/design/theme-studio/pack.test.mjs
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SHEETS, renderPages } from "./build.mjs";
import { PRESETS, checkSchemes, contrast, contrastFailures } from "./data.mjs";
import { colourRow } from "./sheets-advanced.mjs";

const GOOD = PRESETS[0].schemes[0].colors;

test("contrast follows WCAG: black on white is 21:1, a colour on itself 1:1, in either order", () => {
  assert.equal(contrast("#000000", "#ffffff"), 21);
  assert.equal(contrast("#ffffff", "#000000"), 21);
  assert.equal(contrast("#777777", "#777777"), 1);
  assert.equal(contrast("#767676", "#ffffff").toFixed(2), "4.54");
});

test("every scheme the pack proposes passes the contract's contrast rules", () => {
  assert.doesNotThrow(checkSchemes);
  assert.deepEqual(contrastFailures(GOOD), []);
});

test("a scheme that breaks a rule is named with the pair, its ratio and the minimum", () => {
  const failures = contrastFailures({ ...GOOD, text_muted: GOOD.background });
  assert.ok(failures.includes("text_muted on background 1.00 < 4.5"), failures.join("; "));
  assert.ok(failures.every((f) => f.startsWith("text_muted on ")), failures.join("; "));
  const status = contrastFailures({ ...GOOD, status_down: GOOD.surface, primary_text: GOOD.surface });
  assert.ok(status.includes("status_down on surface 1.00 < 3"), status.join("; "));
  assert.ok(status.some((f) => f.startsWith("primary_text on status_down")), status.join("; "));
});

test("the Advanced sheet says Reads well only for a pair that reads at 4.5:1 or more", () => {
  const row = ["primary", "Main colour", "Buttons", "primary_text"];
  assert.match(colourRow(row, null, { ...GOOD, primary: "#000000", primary_text: "#ffffff" }), /Reads well/);
  assert.doesNotMatch(colourRow(row, null, { ...GOOD, primary: "#777777", primary_text: "#888888" }), /Reads well/);
});

test("--render takes the current sheets at their widths, never a stale or stray page", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "theme-studio-html-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const s of SHEETS) for (const w of s.widths) writeFileSync(join(dir, `${s.file}-${w}.html`), "");
  writeFileSync(join(dir, "00-renamed-sheet-1280.html"), "");
  writeFileSync(join(dir, "notes.html"), "");
  const pages = renderPages(dir);
  assert.deepEqual(
    pages.map((p) => p.name),
    SHEETS.flatMap((s) => s.widths.map((w) => `${s.file}-${w}`)),
  );
  assert.deepEqual(pages[0], { name: `${SHEETS[0].file}-${SHEETS[0].widths[0]}`, width: SHEETS[0].widths[0], html: join(dir, `${SHEETS[0].file}-${SHEETS[0].widths[0]}.html`) });
  rmSync(join(dir, `${SHEETS[1].file}-${SHEETS[1].widths[0]}.html`));
  assert.throws(() => renderPages(dir), /02-make-it-yours-1280\.html.*node build\.mjs/s);
});
