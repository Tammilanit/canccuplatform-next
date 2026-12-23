import { describe, expect, it } from "vitest";
import { html } from "../src/html.js";
import { barFor, menuFor, shellPage, type EventInfo } from "../src/shell.js";

const EVENT: EventInfo = { name: "Demo Event", status: "live", timeZone: "UTC" };
const NOW = new Date("2026-03-14T18:42:00Z");

describe("a module switched off (#745)", () => {
  it("leaves the menu, the bar and the shell; `module` names the part (Food is pizza)", () => {
    const every = new Set(["agenda.items.write", "notify.topics.write", "screen.devices.read"]);
    const off = ["notify", "screen"];
    expect(barFor(every, false, off).map((b) => b.id)).toEqual(["agenda", "quick_add"]);
    const food = new Set(["pizza.order.manage", "moments.announce"]);
    // Settings is no part's own page: it lists the settings the person may see (#746).
    expect(menuFor(food, ["pizza"]).flatMap((g) => g.items.map((i) => i.id))).toEqual([
      "desk",
      "announce",
      "settings",
    ]);
    const doc = String(
      shellPage({
        title: "x",
        description: "d",
        body: html``,
        session: { userName: "A", rights: every },
        event: { ...EVENT, off },
        now: NOW,
      }),
    );
    expect(doc).not.toContain("/notify/admin/topics");
    expect(doc).not.toContain("/admin/screen/");
    expect(doc).toContain('href="/agenda/"');
  });
});
