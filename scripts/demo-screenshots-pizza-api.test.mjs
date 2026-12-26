// The wait for Pizza to take ordering on (#1642): it follows admin's settings.changed event, and an
// order opened before that meets the old setting, so every Now shot failed when it came late.
import { strict as assert } from "node:assert";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { flagLate, startOffered, waitForOrdering } from "./demo-screenshots-pizza-api.mjs";

test("the wait ends as soon as Pizza holds ordering on, flagging nothing", async () => {
  let asked = 0;
  await waitForOrdering({
    pause: async () => undefined,
    holds: async () => ++asked === 3,
    flag: async () => assert.fail("no flag while Pizza answers"),
  });
  assert.equal(asked, 3);
});

test("when Pizza never takes it, the wait flags it for the wrapper and fails, naming the wait", async () => {
  let asked = 0;
  let flagged = 0;
  await assert.rejects(
    waitForOrdering({
      seconds: 5,
      pause: async () => undefined,
      holds: async () => (asked++, false),
      flag: async () => void flagged++,
    }),
    /Pizza did not take ordering on within 5 s/,
  );
  assert.equal(asked, 5);
  assert.equal(flagged, 1);
});

// Pizza's log is the wrapper's to print (docker compose logs): the main pass runs before
// any superadmin session exists on a fresh stack, so admin's logs API would refuse it (#1647).
test("the flag is the file the wrapper names, and nothing without one", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pizza-late-"));
  const file = join(dir, ".pizza-late");
  await flagLate(file);
  assert.equal(await readFile(file, "utf8"), "pizza\n");
  await flagLate(undefined);
});

test("Pizza holds ordering on when its Food page offers the CI session a new order", () => {
  assert.equal(startOffered({ status: 200, body: '<a class="lanstage-button" href="/pizza/start">Start</a>' }), true); // prettier-ignore
  assert.equal(startOffered({ status: 200, body: "<p>Ordering is closed</p>" }), false);
  assert.equal(startOffered({ status: 502, body: null }), false);
});
