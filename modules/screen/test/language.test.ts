/**
 * The event's language on the screens (#1606, #1643): admin's `language` setting, English while
 * admin cannot answer. A read that failed is not tried again for 30 s per event, so an admin
 * outage never makes each zone compose and each page load wait for the client's timeout.
 */
import { describe, expect, it } from "vitest";
import { withTenant } from "@lanstage/kit";
import { RETRY_MS, eventLanguage } from "../src/language.js";
import type { Settings } from "../src/health.js";

class Admin implements Settings {
  asked = 0;
  down = false;
  language = "fi";
  ensure(): Promise<void> {
    this.asked += 1;
    return this.down ? Promise.reject(new Error("admin timed out")) : Promise.resolve();
  }
  get(key: string, fallback: string | number | boolean): string | number | boolean {
    return key === "language" ? this.language : fallback;
  }
}

describe("eventLanguage", () => {
  it("is admin's language, English without admin's settings", async () => {
    const admin = new Admin();
    expect(await withTenant("demo", () => eventLanguage(admin))).toBe("fi");
    expect(await eventLanguage(undefined)).toBe("en");
  });

  it("answers English without asking admin again for 30 s after a failed read, per event", async () => {
    const admin = new Admin();
    let now = 1_000_000;
    const clock = (): number => now;
    admin.down = true;
    expect(await withTenant("demo", () => eventLanguage(admin, clock))).toBe("en");
    expect(admin.asked).toBe(1);
    // Every compose and page load within the 30 s answers at once, without waiting on admin.
    expect(await withTenant("demo", () => eventLanguage(admin, clock))).toBe("en");
    expect(admin.asked).toBe(1);
    // Another event is asked on its own.
    expect(await withTenant("other", () => eventLanguage(admin, clock))).toBe("en");
    expect(admin.asked).toBe(2);
    admin.down = false;
    now += RETRY_MS;
    expect(await withTenant("demo", () => eventLanguage(admin, clock))).toBe("fi");
    expect(admin.asked).toBe(3);
  });
});
