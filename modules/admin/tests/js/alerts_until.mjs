// Runs alerts-until.js against a stand-in for the "Alerts on until …" dialog (plan-stack-health B,
// test_health_scripts.py): the date field shows the day the picked chip ends, and a day typed in
// picks the chip that ends then, or none; the field reads the day in the product's words
// ("Sat 14 Nov, end of day", #1591) over the browser's own picker.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const chip = (value, checked = false) =>
  Object.assign(new EventTarget(), { value, checked });
const chips = [
  chip("2026-11-08"),
  chip("2026-11-10"),
  chip("2026-11-14", true),
];
const words = { textContent: "Sat 14 Nov, end of day" };
const box = { hidden: true };
const added = [];
const pickField = {
  classList: { add: (c) => added.push(c) },
  querySelector: (sel) =>
    sel === "[data-lanstage-day-shown]"
      ? words
      : sel === ".lanstage-day-pick__shown"
        ? box
        : null,
};
const day = Object.assign(new EventTarget(), {
  value: "2026-11-14",
  closest: (sel) => (sel === ".lanstage-day-pick" ? pickField : null),
});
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
assert.deepEqual(added, ["lanstage-day-pick--on"], "the words go over the picker");
assert.equal(box.hidden, false, "the words show");
pick(1);
assert.equal(day.value, "2026-11-10", "the field shows the day 3 days ends");
assert.equal(words.textContent, "Tue 10 Nov, end of day", "in the product's words");
day.value = "2026-11-08";
day.dispatchEvent(new Event("input"));
assert.deepEqual(
  chips.map((c) => c.checked),
  [true, false, false],
  "a typed day picks the chip that ends then",
);
day.value = "2026-11-12";
day.dispatchEvent(new Event("input"));
assert.equal(words.textContent, "Thu 12 Nov, end of day", "a typed day reads the same way");
assert.ok(
  chips.every((c) => !c.checked),
  "a day no chip ends on picks none",
);
day.value = "";
day.dispatchEvent(new Event("input"));
assert.equal(words.textContent, "Pick a day", "an emptied field asks for a day");
console.log("ok");
