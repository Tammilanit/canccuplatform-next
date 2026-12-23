/** The tick's read of `moments.enabled` (#745): kept a few seconds, dropped on a flag change, and on by default. */
import { describe, expect, it } from "vitest";
import type { Event, TenantContext } from "@lanstage/kit";
import { MomentsSwitch } from "../src/switch.js";

const ctx = (flags: Record<string, boolean>) => ({ tenant_id: "demo", flags }) as TenantContext;

describe("the tick's Moments switch", () => {
  it("is on with no flag saved and for an event the tenants module does not know", async () => {
    expect(await new MomentsSwitch(() => Promise.resolve(ctx({}))).on("demo")).toBe(true);
    expect(await new MomentsSwitch(() => Promise.resolve(null)).on("demo")).toBe(true);
  });

  it("asks again only after 5 s, or at once after a tenants event of the event", async () => {
    let flags: Record<string, boolean> = { "moments.enabled": false };
    let reads = 0;
    let t = 0;
    const s = new MomentsSwitch(
      () => {
        reads += 1;
        return Promise.resolve(ctx(flags));
      },
      () => t,
    );
    expect(await s.on("demo")).toBe(false);
    flags = { "moments.enabled": true };
    t = 4999;
    expect(await s.on("demo")).toBe(false);
    expect(reads).toBe(1);
    s.handleEvent({ source: "tenants", tenant: "demo", type: "tenants.flags.changed" } as Event);
    expect(await s.on("demo")).toBe(true);
    expect(reads).toBe(2);
  });

  it("keeps its last answer while the tenants module does not answer, and is on without one", async () => {
    let fail = false;
    let t = 0;
    const s = new MomentsSwitch(
      () =>
        fail
          ? Promise.reject(new Error("down"))
          : Promise.resolve(ctx({ "moments.enabled": false })),
      () => t,
    );
    expect(await s.on("demo")).toBe(false);
    fail = true;
    t = 10_000;
    expect(await s.on("demo")).toBe(false);
    expect(await s.on("two")).toBe(true);
  });
});
