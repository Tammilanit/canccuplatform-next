/**
 * The crew spotlight's two Screen-filled choices (#1496, U9 A): Top games and Today in numbers,
 * each a `spotlight` moment in the hero whose content Screen fills live from its own reads.
 */
import { describe, expect, it } from "vitest";
import type { SqlClient } from "@lanstage/kit";
import { spotlightRequest } from "../src/content.js";
import { spotlightView } from "../src/views.js";

const T0 = new Date("2026-03-14T18:00:00Z");
const actor = { user_id: "u_9", name: "Demo Crew" };
// These two read nothing of Moments' own: a query would be a bug.
const c = { query: () => Promise.reject(new Error("no query expected")) } as unknown as SqlClient;

describe("the spotlight's Screen-filled choices", () => {
  it.each(["top_games", "today_numbers"])("starts %s in the hero, from the crew", async (show) => {
    const r = await spotlightRequest(c, { show }, actor, "demo.test", T0);
    expect(r).toMatchObject({ class: "spotlight", template: show, binding: null });
    expect(r.content).toEqual({ from_crew: true });
  });

  it("still refuses a choice it does not know", async () => {
    await expect(spotlightRequest(c, { show: "weather" }, actor, "demo.test", T0)).rejects.toThrow(
      /top games or today in numbers/i,
    );
  });

  it("offers both on the spotlight page", () => {
    const page = String(spotlightView({ zones: ["main"], zoneName: (z) => z, sessions: [], images: [] })); // prettier-ignore
    expect(page).toContain('<option value="top_games">Top games</option>');
    expect(page).toContain('<option value="today_numbers">Today in numbers</option>');
  });
});
