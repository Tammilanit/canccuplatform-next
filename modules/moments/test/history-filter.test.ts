/**
 * The history's filter knows every action a row can carry (#1339): `moved` (Move forward) and the
 * story actions answered 400 on `GET /api/moments/history?action=`, and the page did not offer them.
 */
import { expect, it } from "vitest";
import { filterOf } from "../src/history.js";
import { historyView } from "../src/settings-views.js";

const ACTIONS = [
  "moved",
  "stepped_down",
  "round_started",
  "round_skipped",
  "loop_ended",
  "not_fired",
];

it("filters on every action the history writes", () => {
  for (const action of ACTIONS) expect(filterOf({ action }), action).toEqual({ action });
  expect(() => filterOf({ action: "nothing" })).toThrow();
});

it("offers every action in the page's Outcome filter", () => {
  const page = String(
    historyView({
      rows: [],
      zones: [],
      zoneName: (z) => z,
      filter: {},
      timeZone: "UTC",
      more: null,
    }),
  );
  for (const action of ACTIONS) expect(page, action).toContain(`<option value="${action}"`);
});
