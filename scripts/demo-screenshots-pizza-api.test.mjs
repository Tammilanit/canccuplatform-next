// The wait for Pizza to take ordering on (#1642): it follows admin's settings.changed event, and an
// order opened before that meets the old setting, so every Now shot failed when it came late.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { startOffered, waitForOrdering } from "./demo-screenshots-pizza-api.mjs";

const quiet = { pause: async () => undefined, print: () => assert.fail("nothing to print") };

test("the wait ends as soon as Pizza holds ordering on, reading no log", async () => {
  let asked = 0;
  await waitForOrdering({
    ...quiet,
    holds: async () => ++asked === 3,
    lines: async () => assert.fail("no log while Pizza answers"),
  });
  assert.equal(asked, 3);
});

test("when Pizza never takes it, the wait prints Pizza's log and fails, naming the wait", async () => {
  const printed = [];
  let asked = 0;
  await assert.rejects(
    waitForOrdering({
      seconds: 5,
      pause: async () => undefined,
      holds: async () => (asked++, false),
      lines: async () => [
        { at: "2026-12-25T21:53:40Z", text: "a settings read failed" },
        { at: "2026-12-25T21:53:41Z", text: "still off" },
      ],
      print: (line) => printed.push(line),
    }),
    /Pizza did not take ordering on within 5 s/,
  );
  assert.equal(asked, 5);
  assert.deepEqual(printed, [
    "Pizza's last log lines:",
    "  2026-12-25T21:53:40Z a settings read failed",
    "  2026-12-25T21:53:41Z still off",
  ]);
});

test("a log that cannot be read is said, and the wait still fails", async () => {
  const printed = [];
  await assert.rejects(
    waitForOrdering({
      seconds: 1,
      pause: async () => undefined,
      holds: async () => false,
      lines: async () => {
        throw new Error("HTTP 403");
      },
      print: (line) => printed.push(line),
    }),
    /Pizza did not take ordering on/,
  );
  assert.deepEqual(printed, ["Pizza's log could not be read: HTTP 403"]);
});

test("Pizza holds ordering on when its Food page offers the CI session a new order", () => {
  assert.equal(startOffered({ status: 200, body: '<a class="lanstage-button" href="/pizza/start">Start</a>' }), true); // prettier-ignore
  assert.equal(startOffered({ status: 200, body: "<p>Ordering is closed</p>" }), false);
  assert.equal(startOffered({ status: 502, body: null }), false);
});
