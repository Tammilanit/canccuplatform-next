/**
 * Admin's typed screen actions (#1304, contracts/screen.md, For admin): Reload and Identify sent
 * by admin's service identity, for a person on an incident's page or for the "Reload a stuck
 * screen" auto-fix, through the same queue and audit as the crew's own command route.
 */
import { ServiceIdentity, withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { takeCommands } from "../src/assignments.js";
import { DATABASE_URL, SERVICE_KEY, harness, pairDevice } from "./helpers.js";
import type { Harness } from "./helpers.js";

describe.skipIf(!DATABASE_URL)("commands from admin", () => {
  let h: Harness;
  const send = (device: string, body: unknown, module = "admin", tenant = "alpha") =>
    h.app.inject({
      method: "POST",
      url: `/internal/screen/devices/${device}/commands?tenant_id=${tenant}`,
      headers: {
        host: "screen:8080",
        ...new ServiceIdentity({ module, key: SERVICE_KEY }).headers("screen"),
      },
      payload: body as object,
    });

  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });

  it("queues reload for the device and audits it with the person, or as admin's own", async () => {
    const { id } = await pairDevice(h, "alpha.test", "Stuck one");
    expect((await send(id, { command: "reload", actor_user_id: "u_crew" })).statusCode).toBe(202);
    expect((await send(id, { command: "identify", actor_user_id: null })).statusCode).toBe(202);
    const queued = await withTenant("alpha", () => takeCommands(h.kv, id, h.clock.now));
    expect(queued.map((c) => c.command)).toEqual(["reload", "identify"]);
    const sent = h.audits.filter(
      (a) => a.action === "screen.device.command_sent" && a.target.id === id,
    );
    expect(sent.map((a) => [a.actor_user_id, a.changes])).toEqual([
      ["u_crew", { command: { from: null, to: "reload" } }],
      [null, { command: { from: null, to: "identify" } }],
    ]);
  });

  it("answers admin only, only the typed commands, only the event's own device", async () => {
    const { id } = await pairDevice(h, "alpha.test", "Guarded");
    const refused = await send(id, { command: "reload" }, "moments");
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: { code: "service_forbidden" } });
    expect((await send(id, { command: "test_pattern" })).statusCode).toBe(400);
    expect((await send(id, { command: "rm -rf /" })).statusCode).toBe(400);
    expect((await send(id, { command: "reload" }, "admin", "beta")).statusCode).toBe(404);
    expect((await send("dv_unknown", { command: "reload" })).statusCode).toBe(404);
    const queued = await withTenant("alpha", () => takeCommands(h.kv, id, h.clock.now));
    expect(queued).toEqual([]);
  });
});
