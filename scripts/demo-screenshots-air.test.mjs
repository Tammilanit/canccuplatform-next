// What the moments and announcement shots leave on air (#845): clearAir ends what an earlier group
// left, the announcements are withdrawn one by one, and a cleanup step that fails skips none after
// it. Moments is faked: each call answers from a table and is logged.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { announceCleanup, withdrawAll } from "./demo-screenshots-announce.mjs";
import { clearAir, heldBy } from "./demo-screenshots-moments.mjs";

/** A fake Moments: `answers` maps "METHOD path zone" to a status; the rest answer 200. */
function fakeMoments(body, answers = {}) {
  const calls = [];
  const call = async (method, path, payload) => {
    const key = [method, path, payload?.zone_key].filter(Boolean).join(" ");
    calls.push(key);
    if (method === "GET") return { status: 200, body };
    return { status: answers[key] ?? 200, body: { code: "x" } };
  };
  return { call, calls };
}

test("clearAir takes a zone the rule's moment already left as ended", async () => {
  const left = { id: "m1", class: "info", origin: "rule", zones: ["main", "entrance"] };
  const { call, calls } = fakeMoments(
    { moments: [left], zones: ["main", "entrance"] },
    { "POST /api/moments/moments/m1/end main": 400, "POST /api/moments/moments/m1/end entrance": 409 },
  );
  await clearAir(call);
  assert.deepEqual(calls.slice(1), ["POST /api/moments/moments/m1/end main", "POST /api/moments/moments/m1/end entrance"]);
});

test("clearAir still fails on a crew moment it cannot end", async () => {
  const crew = { id: "m2", class: "info", origin: "crew", zones: [] };
  const { call } = fakeMoments({ moments: [crew], zones: ["main"] }, { "POST /api/moments/moments/m2/end": 400 });
  await assert.rejects(clearAir(call), /ending m2: HTTP 400/);
});

test("a placement timeout keeps its own message when the queue read fails", async () => {
  assert.equal(await heldBy(["main"], () => Promise.reject(new Error("socket hang up"))), "");
  const holder = { id: "m3", class: "info", content: { title: "Doors open" } };
  const { call } = fakeMoments({ moments: [holder], queues: [{ zone_key: "main", holder: "m3" }] });
  assert.equal(await heldBy(["main"], call), ': main held by "Doors open" (info)');
});

test("withdrawn one by one: an id leaves the list only once it is off air", async () => {
  const sent = ["a", "b", "c"];
  const off = async (id) => {
    if (id === "b") throw new Error("withdrawing b: HTTP 500");
  };
  await assert.rejects(withdrawAll(sent, off), /withdrawing b/);
  assert.deepEqual(sent, ["b", "c"], "the cleanup still withdraws b and c");
  await withdrawAll(sent, async () => undefined);
  assert.deepEqual(sent, []);
});

test("a failed withdraw in the cleanup skips neither the other withdraws nor the restore and revokes", async () => {
  const done = [];
  const off = async (id) => {
    done.push(`withdraw ${id}`);
    if (id === "a") throw new Error("withdrawing a: HTTP 409");
  };
  const demo = {
    call: async (method, path) => {
      done.push(`${method} ${path}`);
      return { status: 200, body: { regions: {} } };
    },
    revoke: async (id) => done.push(`revoke ${id}`),
  };
  const screens = ["s1", "s2"].map((id) => ({ paired: { id }, sse: { close: () => done.push(`close ${id}`) } }));
  await assert.rejects(
    announceCleanup({ sent: ["a", "b"], hidden: { regions: { rail: {} } }, screens, demo, off }),
    /withdrawing a: HTTP 409/,
  );
  assert.deepEqual(done.filter((d) => !d.startsWith("GET")), [
    "withdraw a",
    "withdraw b",
    "PUT /api/screen/zones/entrance",
    "close s1",
    "revoke s1",
    "close s2",
    "revoke s2",
  ]);
});
