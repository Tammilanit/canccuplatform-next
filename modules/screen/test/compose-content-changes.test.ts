/** When a zone's content widgets next change by themselves (contentFacts' `changesAt`). */
import { withTenant } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import { describe, expect, it } from "vitest";
import { contentFacts, ROTATE_RETRY_MS } from "../src/compose/content.js";
import type { ContentDeps } from "../src/compose/content.js";
import { noSources } from "../src/compose/sources.js";
import { keepPresence } from "../src/compose/stats.js";
import { MemoryKv } from "../src/kv.js";

const NOW = Date.parse("2026-01-01T12:00:30Z");
const ctx = { tenant_id: "alpha", flags: {} } as unknown as TenantContext;

const deps = (rotatesAt: string) =>
  ({
    kv: new MemoryKv(() => NOW),
    sources: {
      checkinCode: () =>
        Promise.resolve({
          purpose: "arrival",
          code: "x",
          url: "/notify/check-in?p=arrival&c=x",
          valid_until: "2026-01-01T12:01:30Z",
          rotates_at: rotatesAt,
        }),
    },
  }) as unknown as ContentDeps;

describe("the check-in code's next change", () => {
  it("is its rotation while that is ahead", async () => {
    const { changesAt } = await withTenant("alpha", () =>
      contentFacts(
        deps("2026-01-01T12:01:00Z"),
        ctx,
        "main",
        new Set(["checkin_qr"]),
        [],
        NOW,
        true,
      ),
    );
    expect(changesAt).toBe(Date.parse("2026-01-01T12:01:00Z"));
  });

  it("is a short retry when this clock has already passed the rotation", async () => {
    for (const at of ["2026-01-01T12:00:30Z", "2026-01-01T12:00:29.500Z"]) {
      const { changesAt } = await withTenant("alpha", () =>
        contentFacts(deps(at), ctx, "main", new Set(["checkin_qr"]), [], NOW, true),
      );
      expect(changesAt).toBe(NOW + ROTATE_RETRY_MS);
    }
  });
});

describe("Screen's own graphs' next change", () => {
  const MIN = 60_000;
  const zone = { ...ctx, time_zone: "UTC" };
  const count = (at: number) => ({ at, interval_seconds: 60, members: 9, online: 5, in_voice: 1 });
  const facts = async (counted: number[], type = "today_numbers") => {
    const kv = new MemoryKv(() => NOW);
    for (const at of counted) await keepPresence(kv, "alpha", count(at));
    const deps = { kv, sources: noSources } as unknown as ContentDeps;
    const used = new Set([type]);
    return withTenant("alpha", () => contentFacts(deps, zone, "main", used, [], NOW, true));
  };

  it("is the newest hour's end once the counts stopped, so its label comes then (#1142)", async () => {
    const { changesAt } = await facts([NOW - 30 * MIN, NOW - 30_000]);
    expect(changesAt).toBe(Date.parse("2026-01-01T13:00:00Z"));
  });

  it("is when the oldest count leaves the 24 hours, so its bar goes then", async () => {
    const { changesAt } = await facts([NOW - 24 * 60 * MIN + 3 * MIN, NOW - 90 * MIN]);
    expect(changesAt).toBe(NOW + 3 * MIN);
  });

  it("is planned for an activity graph only once it draws, at three hours", async () => {
    const two = [NOW - 90 * MIN, NOW - 30_000];
    expect((await facts(two, "activity_graph")).changesAt).toBeNull();
    const three = [NOW - 150 * MIN, ...two];
    expect((await facts(three, "activity_graph")).changesAt).toBe(Date.parse("2026-01-01T12:00:00Z") + 60 * MIN); // prettier-ignore
  });
});
