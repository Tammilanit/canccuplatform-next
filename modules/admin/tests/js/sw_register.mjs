// Runs shell.js against a stand-in page (test_shell_scripts.py): every organiser page registers
// Notify's /notify/sw.js at scope `/`, the hostname's one worker (D22 A of the App track's plan).
// A worker of admin's own there would replace the hub's, and with it the browser's alerts (#1578).
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const [shellJs] = process.argv.slice(2);
const registered = [];

globalThis.document = {
  visibilityState: "hidden",
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
};
globalThis.window = { addEventListener() {} };
Object.defineProperty(globalThis, "navigator", {
  value: {
    serviceWorker: {
      register: (url, options) => {
        registered.push([url, options]);
        return Promise.resolve({});
      },
    },
  },
  configurable: true,
});
globalThis.setTimeout = () => 0;
globalThis.setInterval = () => 0;

await import(pathToFileURL(shellJs).href);

assert.deepEqual(registered, [["/notify/sw.js", { scope: "/" }]]);
console.log("ok");
