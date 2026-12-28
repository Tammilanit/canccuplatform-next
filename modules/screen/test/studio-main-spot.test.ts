/**
 * The big box is "Main spot" on every Screen studio page (#1706 point 9), as on the Moments pages
 * since #1697: no Studio string says "hero" any more, and where nothing is scheduled the page says
 * what plays instead of "the zone's pool". A layout's own name ("Hero") is the layout's, not ours.
 */
import { describe, expect, it } from "vitest";
import { MESSAGE_KEYS, translator } from "../src/studio/messages.js";

const t = translator("en");
const said = MESSAGE_KEYS.map((key) => [key, t(key)] as const);

describe("the main spot in Screen studio's words", () => {
  it("never says hero", () => {
    expect(said.filter(([, text]) => /\bhero/i.test(text))).toEqual([]);
    expect(t("region.hero")).toBe("Main spot");
    expect(t("hero.role")).toBe("Main spot");
  });

  it("says what plays where nothing is scheduled, not the zone's pool", () => {
    const idle = ["schedule.empty_text", "schedule.now_idle", "at.hero_idle"] as const;
    for (const key of idle) {
      const text = t(key);
      expect(text, key).not.toMatch(/pool/i);
      expect(text, key).toContain("the main spot shows what is new at the event");
    }
  });
});
