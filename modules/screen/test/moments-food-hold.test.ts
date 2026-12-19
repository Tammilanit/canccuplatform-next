/**
 * "Pizza is here"'s full screen for Moments (contracts/screen.md, For Moments; #1184): the event's
 * `food_full_minutes` is Screen's setting, which admin gives only to Screen, so Screen tells it to
 * Moments' service identity, the default for a value out of its range. Read from admin at each
 * ask, an arrival: Screen's held copy may not have followed a change yet.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ServiceIdentity } from "@lanstage/kit";
import { DATABASE_URL, SERVICE_KEY, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";

describe.skipIf(!DATABASE_URL)("the food hold for Moments", () => {
  let h: Harness;
  const moments = new ServiceIdentity({ module: "moments", key: SERVICE_KEY });
  const internal = (url: string, signed = true) =>
    h.app.inject({
      method: "GET",
      url,
      headers: { host: "screen:8080", ...(signed ? moments.headers("screen") : {}) },
    });
  const minutes = async () =>
    (await internal("/internal/screen/food-hold?tenant_id=alpha")).json<{ food_full_minutes: number }>().food_full_minutes; // prettier-ignore

  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });

  it("is the event's setting, 0 included, and 5 by default or out of range", async () => {
    expect(await minutes()).toBe(5);
    h.settings.alpha = { food_full_minutes: 0 };
    expect(await minutes()).toBe(0);
    h.settings.alpha = { food_full_minutes: 15 };
    expect(await minutes()).toBe(15);
    h.settings.alpha = { food_full_minutes: 31 };
    expect(await minutes()).toBe(5);
  });

  it("reads admin's value afresh, not a copy that has not followed a change yet", async () => {
    h.settingsWrites.values.alpha = { food_full_minutes: 2 };
    expect(await minutes()).toBe(2);
  });

  it("answers only Moments' service identity, and 404 for an event it does not know", async () => {
    expect((await internal("/internal/screen/food-hold?tenant_id=alpha", false)).statusCode).toBe(401); // prettier-ignore
    expect((await internal("/internal/screen/food-hold?tenant_id=zzz")).statusCode).toBe(404);
  });
});
