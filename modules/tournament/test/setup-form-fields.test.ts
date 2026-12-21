// The session form's own checks in the browser (#1258): a bad link is refused before the save, so
// the lead never loses the other edits of that save to a server-side refusal.
import { describe, expect, test } from "vitest";
import { sessionForm } from "../src/pages/setup-form.js";

const form = sessionForm({
  action: "/tournament/crew/sessions",
  s: null,
  zone: "UTC",
  tournament: undefined,
  catalogue: [],
  preview: null,
  points: { ranks: [10, 6, 4], rest: 1, no_show: 0 },
  lobbyMinutes: 15,
  places: [],
}).toString();

describe("the instructions link field", () => {
  test("is a link field that takes https links only, as the API does", () => {
    const input = /<input[^>]*name="instructions_url"[^>]*>/.exec(form)?.[0] ?? "";
    expect(input).toContain('type="url"');
    const pattern = /pattern="([^"]+)"/.exec(input)?.[1] ?? "";
    const takes = new RegExp(`^(?:${pattern})$`, "v");
    expect(takes.test("https://example.org/rules")).toBe(true);
    // The scheme in any case, as the API's `new URL` takes it and stores it normalised (#1416).
    for (const good of ["HTTPS://example.org/rules", "Https://example.org"])
      expect(takes.test(good), good).toBe(true);
    for (const bad of [
      "http://example.org/rules",
      "HTTP://example.org",
      "example.org",
      "ftp://example.org",
    ])
      expect(takes.test(bad), bad).toBe(false);
  });
});
