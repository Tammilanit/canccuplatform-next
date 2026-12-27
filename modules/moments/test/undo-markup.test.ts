/**
 * What waits 10 s with Undo in the shell's undo bar (#1603): a scheduled announcement's withdraw
 * (one that is out goes off at once, Q2), a story's Remove step and Remove this trigger, and the
 * storyboards' resets. The bar itself is packages/ui undo.js; undo-places.browser.test.ts runs
 * it on these pages.
 */
import { html } from "@lanstage/ui";
import { describe, expect, it } from "vitest";
import { listView } from "../src/announce/list-views.js";
import { change, chip } from "../src/story/builder-fields.js";

const listed = (id: string, status: string) => ({
  id,
  status,
  title: `Doors <${id}>`,
  level: "info" as const,
  when: "at 20:15",
});

describe("undo markup in Moments (#1603)", () => {
  it("withdraws a scheduled announcement with Undo, one that is out at once", () => {
    const page = String(
      listView({
        listed: [listed("an_1", "scheduled"), listed("an_2", "live")],
        canWrite: true,
        templates: [],
        canDeleteTemplates: false,
      }),
    );
    const form = (id: string) =>
      page.split(`action="/moments/announce/${id}/withdraw"`)[1]?.split(">")[0] ?? "";
    expect(form("an_1")).toContain(
      'data-lanstage-undo data-undo-text="&quot;Doors &lt;an_1&gt;&quot; withdrawn" data-undo-hide="#announcement-an_1"',
    );
    expect(page).toContain('id="announcement-an_1"');
    expect(form("an_2")).not.toContain("data-lanstage-undo");
  });

  it("holds a scheduled withdraw to the seconds left before it goes out (#1650)", () => {
    const page = String(
      listView({
        listed: [{ ...listed("an_1", "scheduled"), dueIn: 125 }],
        canWrite: true,
        templates: [],
        canDeleteTemplates: false,
      }),
    );
    expect(page).toContain('data-undo-hide="#announcement-an_1" data-undo-by="125"');
  });

  it("withdraws one timed by its run-of-show item at once (#1666)", () => {
    const page = String(
      listView({
        listed: [{ ...listed("an_1", "scheduled"), dueIn: 125, withItem: true }],
        canWrite: true,
        templates: [],
        canDeleteTemplates: false,
      }),
    );
    expect(page).toContain('action="/moments/announce/an_1/withdraw"');
    expect(page).not.toContain("data-lanstage-undo");
  });

  it("a removal's submit button carries what the bar says and hides", () => {
    const button = String(
      change("s1_remove", "yes", "Remove step", undefined, { text: "Step 2 removed", hide: "#x" }),
    );
    expect(button).toContain(
      'data-lanstage-undo data-undo-text="Step 2 removed" data-undo-hide="#x"',
    );
    expect(String(change("s1_up", "yes", "Earlier"))).not.toContain("data-lanstage-undo");
    expect(String(chip("Face", html`body`, { id: "trigger-0" }))).toContain('id="trigger-0"');
  });
});
