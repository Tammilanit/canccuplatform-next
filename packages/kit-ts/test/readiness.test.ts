import { describe, expect, it } from "vitest";
import {
  ServiceForbidden,
  onlyAdminReadiness,
  readinessBody,
  readinessCheck,
} from "../src/index.js";

const check = {
  id: "screen.zones",
  name: "Screens",
  severity: "minor",
  ready: false,
  text: "The café has no screen",
  why: "The other three places have one.",
  read_right: "screen.devices.read",
  fix: { href: "/admin/screen/devices", label: "Pair a screen", right: "screen.devices.pair" },
} as const;

describe("readiness (contracts/admin.md, Before the doors open)", () => {
  it("answers the one shape the Python kit answers", () => {
    expect(readinessBody([readinessCheck(check)])).toEqual({ checks: [check] });
  });

  it("refuses a severity outside serious and minor", () => {
    expect(() => readinessCheck({ ...check, severity: "blocker" as never })).toThrow(/severity/);
  });

  it("lets admin alone read it", () => {
    expect(() => {
      onlyAdminReadiness("admin");
    }).not.toThrow();
    expect(() => {
      onlyAdminReadiness("screen");
    }).toThrow(ServiceForbidden);
    expect(() => {
      onlyAdminReadiness(undefined);
    }).toThrow(ServiceForbidden);
    expect(() => {
      onlyAdminReadiness(null);
    }).toThrow(ServiceForbidden);
  });
});
