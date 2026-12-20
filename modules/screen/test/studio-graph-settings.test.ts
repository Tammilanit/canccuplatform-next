// @vitest-environment happy-dom
/**
 * The activity graph's settings with the selected box (design v8 sheet 16; #987): what it shows,
 * over what, as what and coloured by top game, saved on each `activity_graph` entry of the box's
 * own list, only what differs from the defaults.
 */
import type { HTMLElement, HTMLInputElement, HTMLSelectElement } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";
import { document, open, win, zone } from "./studio-zone-page.js";

afterEach(() => {
  document.body.innerHTML = "";
  win.sessionStorage.clear();
});

const ownList = (r: HTMLElement) => {
  (r.querySelector("[data-mode=own]+label") as HTMLElement).click();
};
const set = (r: HTMLElement, name: string, value: string) => {
  const field = r.querySelector(`[name=${name}]`) as HTMLSelectElement | HTMLInputElement;
  field.value = value;
  field.dispatchEvent(new win.Event("change", { bubbles: true }));
};
type Regions = Record<string, { widgets?: Record<string, unknown>[] }>;

describe("the activity graph's settings", () => {
  it("show with a box that lists the graph, and save its metric, window, type and colour", async () => {
    const { region, calls, submit } = await open(zone({ layout_id: "dashboard" }));
    const online = region("online");
    const part = online.querySelector("[data-activity-graph]") as HTMLElement;
    expect(part.hidden).toBe(false);
    expect((region("voice").querySelector("[data-activity-graph]") as HTMLElement).hidden).toBe(
      true,
    );
    ownList(online);
    set(online, "graph_metric", "games");
    set(online, "graph_window", "event");
    set(online, "graph_type", "hour_by_day");
    await submit();
    const regions = calls[0]?.body.regions as Regions;
    expect(regions.online?.widgets).toEqual([
      {
        widget: "activity_graph",
        props: { metric: "games", window: "event", type: "hour_by_day" },
      },
    ]);
  });

  it("saves a custom window in hours and the colour by top game", async () => {
    const { region, calls, submit } = await open(zone({ layout_id: "dashboard" }));
    const online = region("online");
    ownList(online);
    set(online, "graph_window", "custom");
    set(online, "graph_hours", "48");
    (online.querySelector("[name=graph_colour]") as HTMLInputElement).click();
    await submit();
    const regions = calls[0]?.body.regions as Regions;
    expect(regions.online?.widgets).toEqual([
      { widget: "activity_graph", props: { window: 48, colour: "top_game" } },
    ]);
  });

  it("reads the saved settings back into the fields", async () => {
    const saved = { widgets: [{ widget: "activity_graph", props: { metric: "in_voice", window: 72, type: "area" } }] }; // prettier-ignore
    const { region } = await open(zone({ layout_id: "dashboard", regions: { online: saved } }));
    // The option drawn selected: happy-dom's `select.value` misreads a page's last option.
    const value = (name: string) => {
      const field = region("online").querySelector(`[name=${name}]`) as HTMLInputElement;
      return field.querySelector("option[selected]")?.getAttribute("value") ?? field.value;
    };
    expect([value("graph_metric"), value("graph_window"), value("graph_hours"), value("graph_type")]).toEqual(["in_voice", "custom", "72", "area"]); // prettier-ignore
  });

  it("saves a box of two different graphs unchanged: the second keeps its own props", async () => {
    const widgets = [
      { widget: "activity_graph", props: { metric: "in_voice" } },
      { widget: "activity_graph", props: { window: "event", type: "area" } },
    ];
    const { region, calls, submit } = await open(
      zone({ layout_id: "dashboard", regions: { online: { widgets } } }),
    );
    ownList(region("online"));
    await submit();
    const regions = calls[0]?.body.regions as Regions;
    expect(regions.online?.widgets).toEqual(widgets);
  });

  // #1329 item 15: the save above changes nothing, so it would pass were every graph rewritten.
  it("saves an edit to the first of two graphs on that graph alone", async () => {
    const widgets = [
      { widget: "activity_graph", props: { metric: "in_voice" } },
      { widget: "activity_graph", props: { window: "event", type: "area" } },
    ];
    const { region, calls, submit } = await open(
      zone({ layout_id: "dashboard", regions: { online: { widgets } } }),
    );
    const online = region("online");
    ownList(online);
    set(online, "graph_metric", "messages");
    set(online, "graph_type", "hour_by_day");
    await submit();
    const regions = calls[0]?.body.regions as Regions;
    expect(regions.online?.widgets).toEqual([
      { widget: "activity_graph", props: { metric: "messages", type: "hour_by_day" } },
      { widget: "activity_graph", props: { window: "event", type: "area" } },
    ]);
  });
});
