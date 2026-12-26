// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { clockText, dateText } from "../src/frames.js";
import { language, say, sayScope, setLanguage } from "../src/words.js";

afterEach(() => setLanguage("en"));

describe("the screen's words (#1606)", () => {
  it("speaks English until it learns the event's language, Finnish once told", () => {
    expect(language()).toBe("en");
    expect(say("frame.offline_since", { time: "20:30" })).toBe("offline since 20:30");
    expect(setLanguage("fi")).toBe(true);
    expect(say("frame.offline_since", { time: "20.30" })).toBe("ei yhteyttä klo 20.30 alkaen");
  });

  it("says whether the language changed, and keeps English for a language it has no words for", () => {
    expect(setLanguage("en")).toBe(false);
    expect(setLanguage("sv")).toBe(false);
    expect(language()).toBe("en");
  });

  it("gives templates the words as a nested say scope in the current language", () => {
    setLanguage("fi");
    const scope = sayScope() as { frame: Record<string, string> };
    expect(scope.frame.identify).toBe("Tunnista");
  });

  it("writes the clock and the date by the language", () => {
    const ms = Date.UTC(2026, 10, 14, 18, 30);
    expect(clockText(ms, "UTC")).toBe("18:30");
    expect(dateText(ms, "UTC")).toBe("Sat 14 Nov");
    setLanguage("fi");
    expect(clockText(ms, "UTC")).toBe("18.30");
    expect(dateText(ms, "UTC")).toBe("la 14.11.");
  });
});
