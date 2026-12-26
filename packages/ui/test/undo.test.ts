/** The undo and question markup (#1603), held equal to kit-py's by undo-cases.json. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { attrs } from "../src/html.js";
import { askAttrs, undoAttrs, undoBar, type Ask } from "../src/undo.js";

interface Cases {
  ask: { in: Ask; out: string }[];
  undo: { in: { text: string; hide?: string; next?: string }; out: string }[];
  bar: { in: Parameters<typeof undoBar>[0]; out: string }[];
}
const cases = JSON.parse(
  readFileSync(new URL("./undo-cases.json", import.meta.url), "utf8"),
) as Cases;

describe("undo markup (#1603)", () => {
  it.each(cases.ask)("askAttrs $in.title", (c) => {
    expect(String(attrs(askAttrs(c.in)))).toBe(c.out);
  });
  it.each(cases.undo)("undoAttrs $in.text", (c) => {
    expect(String(attrs(undoAttrs(c.in.text, c.in.hide, c.in.next)))).toBe(c.out);
  });
  it.each(cases.bar)("undoBar $in.text", (c) => {
    expect(String(undoBar(c.in))).toBe(c.out);
  });
});
