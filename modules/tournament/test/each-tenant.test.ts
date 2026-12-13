// The background loops (main.ts: upkeep, clips, test run, schedule) go on past one event's error
// (#1144): it is logged with the event, and the next event's work still runs.
import { describe, expect, test } from "vitest";
import { eachTenant } from "../src/each-tenant.js";

describe("eachTenant", () => {
  test("the first tenant's step throws: it is logged with the tenant, the second still runs", async () => {
    const warned: { obj: object; msg: string }[] = [];
    const log = { warn: (obj: object, msg: string) => void warned.push({ obj, msg }) };
    const ran: string[] = [];
    const boom = new Error("codec down");
    await eachTenant(["one", "two"], log, "the clips' codec step failed", (tenant) => {
      ran.push(tenant);
      return tenant === "one" ? Promise.reject(boom) : Promise.resolve();
    });
    expect(ran).toEqual(["one", "two"]);
    expect(warned).toEqual([
      { obj: { err: boom, tenant: "one" }, msg: "the clips' codec step failed" },
    ]);
  });
});
