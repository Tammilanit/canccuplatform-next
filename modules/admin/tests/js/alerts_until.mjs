// Runs alerts-until.js against a stand-in for the "Alerts on until …" dialog (plan-stack-health B,
// test_health_scripts.py): the date field shows the day the picked chip ends, and a day typed in
// picks the chip that ends then, or none.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const chip = (value, checked = false) =>
  Object.assign(new EventTarget(), { value, checked });
const chips = [
  chip("2026-11-08"),
  chip("2026-11-10"),
  chip("2026-11-14", true),
];
const day = Object.assign(new EventTarget(), { value: "2026-11-14" });
globalThis.document = {
  querySelector: (sel) =>
    sel === 'input[name="alerts_until_day"]' ? day : null,
  querySelectorAll: (sel) =>
    sel === 'input[name="alerts_until"]' ? chips : [],
};

await import(pathToFileURL(process.argv[2]).href);
const pick = (n) => {
  chips.forEach((c, i) => (c.checked = i === n));
  chips[n].dispatchEvent(new Event("change"));
};
pick(1);
assert.equal(day.value, "2026-11-10", "the field shows the day 3 days ends");
day.value = "2026-11-08";
day.dispatchEvent(new Event("input"));
assert.deepEqual(
  chips.map((c) => c.checked),
  [true, false, false],
  "a typed day picks the chip that ends then",
);
day.value = "2026-11-12";
day.dispatchEvent(new Event("input"));
assert.ok(
  chips.every((c) => !c.checked),
  "a day no chip ends on picks none",
);
console.log("ok");
