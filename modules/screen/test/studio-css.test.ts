/**
 * studio.css's own disclosure markers (#1413): a summary that draws "▾" itself also hides the
 * native one, or WebKit draws its triangle beside it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CSS = readFileSync(join(import.meta.dirname, "../static/studio.css"), "utf8");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("studio.css disclosure markers", () => {
  const drawn = [...CSS.matchAll(/^([^{}\n]*summary)::after \{[^}]*content: "▾"/gm)].map((m) => m[1] ?? ""); // prettier-ignore

  it("finds the summaries that draw their own marker", () => {
    expect(drawn).toEqual(expect.arrayContaining([".lanstage-studio-setup summary"]));
  });

  it.each(drawn)("%s hides the native marker", (summary) => {
    const rule = (selector: string) =>
      new RegExp(`^${escape(selector)} \\{([^}]*)\\}`, "m").exec(CSS)?.[1] ?? "";
    expect(rule(summary)).toMatch(/list-style: none;/);
    expect(rule(`${summary}::-webkit-details-marker`)).toMatch(/display: none;/);
  });
});
