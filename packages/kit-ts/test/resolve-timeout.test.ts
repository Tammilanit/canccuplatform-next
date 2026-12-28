/** A tenants module that never answers (#1696): every call to it has a limit. */
import { describe, expect, it, vi } from "vitest";
import { TENANTS_ASK_TIMEOUT_MS, TenantResolver, TenantsUnavailable } from "../src/index.js";

describe("a tenants module that never answers (#1696)", () => {
  /** Hangs until aborted, as a stuck tenants module does; `ignore` also ignores the abort. */
  function hanging(ignore = false) {
    const signals: (AbortSignal | undefined)[] = [];
    const fetch = (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      signals.push(init?.signal ?? undefined);
      return new Promise((_resolve, reject) => {
        if (!ignore)
          init?.signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
      });
    };
    return { signals, fetch };
  }

  it("is unavailable within the default limit of a few seconds", async () => {
    vi.useFakeTimers();
    try {
      const resolver = new TenantResolver({ tenantsUrl: "http://t", fetch: hanging().fetch });
      const asked = resolver.byId("old-event").then(
        () => "answered",
        (err: unknown) => err,
      );
      await vi.advanceTimersByTimeAsync(TENANTS_ASK_TIMEOUT_MS - 1);
      let settled: unknown = "pending";
      void asked.then((v) => (settled = v));
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      expect(await asked).toBeInstanceOf(TenantsUnavailable);
      expect(TENANTS_ASK_TIMEOUT_MS).toBeGreaterThanOrEqual(1000);
      expect(TENANTS_ASK_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up even when the fetch ignores the abort, and resolves hosts the same way", async () => {
    const resolver = new TenantResolver({
      tenantsUrl: "http://t",
      fetch: hanging(true).fetch,
      timeoutMs: 30,
    });
    await expect(resolver.byId("old-event")).rejects.toThrow(TenantsUnavailable);
    await expect(resolver.resolve("demo.example.org")).rejects.toThrow(TenantsUnavailable);
  });

  it("aborts the call it gave up on", async () => {
    const tenants = hanging();
    const resolver = new TenantResolver({
      tenantsUrl: "http://t",
      fetch: tenants.fetch,
      timeoutMs: 30,
    });
    await expect(resolver.byId("old-event")).rejects.toThrow(TenantsUnavailable);
    expect(tenants.signals[0]?.aborted).toBe(true);
  });

  it("lets a caller's own shorter limit win", async () => {
    // A limit shorter than the default is the caller's to set: the resolver neither raises it to
    // the default nor waits past it.
    vi.useFakeTimers();
    try {
      const resolver = new TenantResolver({
        tenantsUrl: "http://t",
        fetch: hanging().fetch,
        timeoutMs: 20,
      });
      let settled: unknown = "pending";
      const asked = resolver.byId("old-event").then(
        () => "answered",
        (err: unknown) => err,
      );
      void asked.then((v) => (settled = v));
      await vi.advanceTimersByTimeAsync(19);
      expect(settled).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toBeInstanceOf(TenantsUnavailable);
    } finally {
      vi.useRealTimers();
    }
  });
});
