// Runs mute-for.js against a stand-in for the mute sheet (frame 03 C, test_health_scripts.py): its
// button names the time the picked choice mutes for (#1591).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const choice = (value, says, checked = false) =>
  Object.assign(new EventTarget(), { value, checked, dataset: { lanstageSays: says } });
const choices = [
  choice("15m", "Mute for 15 min"),
  choice("1h", "Mute for 1 hour", true),
  choice("until_0600", "Mute until 06:00"),
];
const button = { textContent: "Mute for 1 hour" };
globalThis.document = {
  querySelector: (sel) =>
    sel === 'form[action$="/mute"] button[type="submit"]' ? button : null,
  querySelectorAll: (sel) =>
    sel === 'input[name="for"][data-lanstage-says]' ? choices : [],
};

const script = pathToFileURL(process.argv[2]).href;
await import(script);
const pick = (n) => {
  choices.forEach((c, i) => (c.checked = i === n));
  choices[n].dispatchEvent(new Event("change"));
};
pick(0);
assert.equal(button.textContent, "Mute for 15 min");
pick(2);
assert.equal(button.textContent, "Mute until 06:00");

// A reload the browser restores comes back with another choice checked and no change event; the
// server drew the default's words, so the script reads the checked choice when it loads.
choices.forEach((c, i) => (c.checked = i === 2));
button.textContent = "Mute for 1 hour";
// A second, fresh load: the script is CommonJS to node, whose cache ignores a URL query.
await import(
  `data:text/javascript,${encodeURIComponent(readFileSync(process.argv[2], "utf8"))}`
);
assert.equal(button.textContent, "Mute until 06:00", "a restored choice names its time");
console.log("ok");
