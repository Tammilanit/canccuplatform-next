// Which screen shots a run takes (stack/screen-views.mjs, docs/ci.md#tiers). The 2K views
// (WIDE_VIEWS) go with their theme's run or a run that names them, never with another theme's
// (#1329 item 41): a slip here would drop the 2K shots from CI unseen, or take them everywhere.
import { describe, expect, it } from "vitest";
import { WIDE_VIEWS, chosen, nameOf } from "./stack/screen-views.mjs";

const QHD: [number, number] = [2560, 1440];
const lobby = nameOf("synthwave", "tourney-lobby", QHD);

describe("the screen shots a run takes", () => {
  it("lists Synthwave's tournament lobby at 2K", () => {
    expect(WIDE_VIEWS.synthwave).toContainEqual(["tourney-lobby", QHD]);
  });

  it("takes a theme's 2K views in that theme's run", () => {
    expect(chosen({ themes: ["synthwave"] })).toContain(lobby);
  });

  it("takes a 2K view in any run that names it", () => {
    expect(chosen({ themes: ["default"], shots: [lobby] })).toContain(lobby);
  });

  it("leaves another theme's 2K views out of a run of the default theme alone", () => {
    const run = chosen({ themes: ["default"] });
    expect(run).not.toContain(lobby);
    expect(run.filter((n) => n.endsWith("-2560x1440") && !n.startsWith("theming-default-"))).toEqual([]); // prettier-ignore
    // The default theme's own 2K header shots stay.
    expect(run).toContain(nameOf("default", "pulse-chart-hero", QHD));
  });
});
