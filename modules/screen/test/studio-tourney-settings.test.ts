// @vitest-environment happy-dom
/**
 * A tournament box tied to one tournament in Studio (#1495, D9): the part shows with a box that
 * lists a tournament widget, and saves `props.tournament_id` on each of its tournament entries;
 * following the most important one saves nothing.
 */
import type { HTMLElement, HTMLOptionElement, HTMLSelectElement } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import { document, open, win, zone } from "./studio-zone-page.js";

afterEach(() => {
  document.body.innerHTML = "";
  win.sessionStorage.clear();
});

type Regions = Record<string, { widgets?: Record<string, unknown>[] }>;
const live = {
  switches: [],
  now: {},
  shape: null,
  tournaments: [
    { id: "tn_demo", name: "Demo Cup" },
    { id: "tn_kids", name: "Kids Cup" },
  ],
};
const own = (widgets: Record<string, unknown>[]) =>
  zone({ layout_id: "pulse", regions: { rail: { widgets } } });
// happy-dom counts the whitespace before the first option in `selectedIndex`, so the drawn choice
// is read from the markup (a browser's `value` is right).
const drawn = (r: HTMLElement) =>
  r.querySelector<HTMLOptionElement>("[name=tourney_pin] option[selected]");
const pick = (r: HTMLElement, value: string) => {
  const field = r.querySelector("[name=tourney_pin]") as HTMLSelectElement;
  field.value = value;
  field.dispatchEvent(new win.Event("change", { bubbles: true }));
};

describe("a tournament box's tie to one tournament", () => {
  it("shows with a box that lists standings, offering the event's tournaments", async () => {
    const { region } = await open(own([{ widget: "leaderboard" }]), null, BUILT_IN_LAYOUTS, live);
    const part = region("rail").querySelector("[data-tourney-pin]") as HTMLElement;
    expect(part.hidden).toBe(false);
    const options = [...part.querySelectorAll("option")].map((o) => o.textContent);
    expect(options).toEqual(["The one that matters most now", "Demo Cup", "Kids Cup"]);
  });

  it("saves the tie on each tournament entry of the box, and none for the default", async () => {
    const widgets = [{ widget: "leaderboard" }, { widget: "stats" }, { widget: "tournament_progress" }]; // prettier-ignore
    const { region, calls, submit } = await open(own(widgets), null, BUILT_IN_LAYOUTS, live);
    pick(region("rail"), "tn_kids");
    await submit();
    expect((calls[0]?.body.regions as Regions).rail?.widgets).toEqual([
      { widget: "leaderboard", props: { tournament_id: "tn_kids" } },
      { widget: "stats" },
      { widget: "tournament_progress", props: { tournament_id: "tn_kids" } },
    ]);
  });

  it("drops the tie when the box follows the most important one again", async () => {
    const tied = own([{ widget: "leaderboard", props: { tournament_id: "tn_kids" } }]);
    const { region, calls, submit } = await open(tied, null, BUILT_IN_LAYOUTS, live);
    expect(drawn(region("rail"))?.value).toBe("tn_kids");
    pick(region("rail"), "");
    await submit();
    expect((calls[0]?.body.regions as Regions).rail?.widgets).toEqual([{ widget: "leaderboard" }]);
  });

  it("keeps a tie to a removed tournament as it is, named so", async () => {
    const tied = own([{ widget: "leaderboard", props: { tournament_id: "tn_gone" } }]);
    const { region } = await open(tied, null, BUILT_IN_LAYOUTS, live);
    expect(drawn(region("rail"))?.value).toBe("tn_gone");
    expect(drawn(region("rail"))?.textContent).toBe("A removed tournament");
  });
});
