/** Admin's readiness read (contracts/theming.md, For admin; #1599): a theme is published. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DATABASE_URL, caller, code, harness, seedRevision } from "./helpers.js";
import type { Harness } from "./helpers.js";

describe.skipIf(!DATABASE_URL)("GET /internal/theming/readiness", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await harness();
    await seedRevision(h, "alpha", 1, { colors: { accent: "#fbbf24" } });
  });
  afterAll(async () => {
    await h.close();
  });

  const read = (tenant: string, who = "admin") =>
    h.app.inject({
      method: "GET",
      url: `/internal/theming/readiness?tenant_id=${tenant}`,
      headers: { host: "theming:8080", ...caller(who) },
    });

  it("is missing while the event has published no theme", async () => {
    const res = await read("beta");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      checks: [
        {
          id: "theming.published",
          name: "theme",
          severity: "minor",
          ready: false,
          text: "No theme is published",
          why: "The screens and the hub show the platform's plain look.",
          read_right: "theming.theme.write",
          fix: { href: "/theming/studio/", label: "Publish a theme", right: "theming.theme.write" },
        },
      ],
    });
  });

  it("is ready once a revision is published", async () => {
    const res = await read("alpha");
    expect(res.json()).toMatchObject({ checks: [{ id: "theming.published", ready: true }] });
  });

  it("answers admin alone, and only for an event it knows", async () => {
    expect(code(await read("alpha", "screen"))).toBe("service_forbidden");
    expect((await read("nowhere")).statusCode).toBe(404);
  });
});
