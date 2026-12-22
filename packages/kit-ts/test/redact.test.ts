// canccumanager's redaction tests (`logs.test.ts`, D13), with the patterns now the kit's own;
// kit-py's test_redact.py holds the same cases.
import { describe, expect, it } from "vitest";
import { REDACTED, redactLine, redactLines } from "../src/index.js";

describe("redactLine", () => {
  it("masks bearer tokens, key=value secrets, webhooks and leaves other text", () => {
    const line =
      "auth Bearer abcdef1234567890 token=hunter2 https://discord.com/api/webhooks/1/xyz ok";
    const out = redactLine(line);
    expect(out).not.toMatch(/abcdef1234567890|hunter2|webhooks/);
    expect(out).toContain(REDACTED);
    expect(out.endsWith(" ok")).toBe(true);
  });

  it("takes a key=value secret with its name", () => {
    expect(redactLine("password=hunter2 started")).toBe("[redacted] started");
  });

  it.each([
    ['api_key: "s3cr3t-value"', "s3cr3t-value"],
    ["API-KEY=abc123", "abc123"],
    ["secret='opensesame'", "opensesame"],
    ["passwd = letmein", "letmein"],
  ])("masks %s", (line, value) => {
    const out = redactLine(line);
    expect(out).not.toContain(value);
    expect(out.startsWith(REDACTED)).toBe(true);
  });

  it("masks three-part tokens and discordapp webhooks", () => {
    // Built here, not written out: a literal in the shape of a bot token trips secret scanning.
    const token = ["a1".repeat(13), "b2".repeat(3), "c3".repeat(14)].join(".");
    expect(redactLine(`login ${token} done`)).toBe("login [redacted] done");
    expect(redactLine("hook https://discordapp.com/api/webhooks/9/z-y")).toBe("hook [redacted]");
  });

  it("leaves plain lines as they are, every time (no regex state between calls)", () => {
    const line = "info   render job 4182 queued deck=asset_77 slides=48";
    expect(redactLine(line)).toBe(line);
    expect(redactLine("token=1")).toBe(REDACTED);
    expect(redactLine("token=1")).toBe(REDACTED);
  });

  it("redactLines keeps the order", () => {
    expect(redactLines(["a", "token=1", "b"])).toEqual(["a", REDACTED, "b"]);
  });
});
