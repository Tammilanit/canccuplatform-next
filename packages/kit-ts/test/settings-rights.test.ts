import { describe, expect, it } from "vitest";
import { mayReadSettings, mayWriteSettings, settingsWriteRight } from "../src/index.js";

// Who may see and change a module's settings (#746, contracts/admin.md, Settings): the same rule
// as kit-py's lanstage_kit.settings_rights, which admin's settings API checks.
describe("settings rights", () => {
  it("lets a module lead change that module's settings and no other's", () => {
    const lead = new Set(["pizza.settings.write", "pizza.order.manage"]);
    expect(settingsWriteRight("pizza")).toBe("pizza.settings.write");
    expect(mayWriteSettings(lead, "pizza")).toBe(true);
    expect(mayWriteSettings(lead, "screen")).toBe(false);
    expect(mayReadSettings(lead, "screen")).toBe(false);
  });

  it("lets organisers change every module's settings", () => {
    const organiser = new Set(["admin.settings.read", "admin.settings.write"]);
    for (const module of ["pizza", "games", "admin"]) {
      expect(mayWriteSettings(organiser, module)).toBe(true);
      expect(mayReadSettings(organiser, module)).toBe(true);
    }
  });

  it("shows a module's other crew its settings read-only", () => {
    const crew = new Set(["pizza.order.manage"]);
    expect(mayReadSettings(crew, "pizza")).toBe(true);
    expect(mayWriteSettings(crew, "pizza")).toBe(false);
    expect(mayWriteSettings(new Set(["admin.settings.read"]), "pizza")).toBe(false);
  });

  it("shows nobody else a module's settings", () => {
    expect(mayReadSettings(new Set(), "pizza")).toBe(false);
    expect(mayReadSettings(new Set(["pizzas.order.manage", "games.notes.write"]), "pizza")).toBe(
      false,
    );
  });

  it("keeps admin's own settings the organisers'", () => {
    const onDuty = new Set(["admin.health.read", "admin.alerts.ack"]);
    expect(mayReadSettings(onDuty, "admin")).toBe(false);
    expect(mayWriteSettings(onDuty, "admin")).toBe(false);
  });
});
