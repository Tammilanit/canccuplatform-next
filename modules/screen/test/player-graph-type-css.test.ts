/**
 * The graphs' small labels on the type scale (#1030): the legend, the initials over the bars, the
 * heat map's day names and hours drew at 3u, under the meta step (3.4u), and the guard's `scale`
 * check flagged them. A stylesheet check, as no layout engine runs in unit tests; the guard run
 * looks at the result.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (file: string) =>
  readFileSync(new URL(`../player/src/${file}`, import.meta.url), "utf8");
// The roles moved to type-scale-roles.css, loaded right after it (the file-size rule).
const scale = read("type-scale.css") + read("type-scale-roles.css");

describe("the graphs' labels", () => {
  it.each(["graphs.css", "graph-heat.css"])("%s sizes no text of its own", (file) => {
    expect(read(file)).not.toMatch(/font-size:\s*calc\(3 \*/);
  });

  it.each(["legend", "initial", "day-name", "heat-hours"])("the %s is meta", (part) => {
    const meta = scale.match(/:is\(([^)]*)\)\s*\{\s*font-size: var\(--lanstage-type-meta\)/)?.[1];
    expect(meta).toContain(`.lanstage-widget__${part}`);
  });
});
