// Runs storage.js against a small stand-in for the Storage section (test_storage_script.py): the
// bucket's fields follow the choice, Test answers in place, and Save waits for a passed test of
// the values now in the form.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const values = { storage_kind: "platform", endpoint: "", secret: "", version: "0" };
const radio = (value) => ({ value, get checked() { return values.storage_kind === value; } });
const radios = [radio("platform"), radio("s3")];
const fields = { hidden: false };
const answer = { innerHTML: "", textContent: "" };
const save = { disabled: false };
const test = new EventTarget();
Object.assign(test, { hidden: false, disabled: false, formAction: "/admin/event/storage/test" });
const form = new EventTarget();
form.querySelector = (sel) =>
  ({
    "[data-lanstage-bucket]": fields,
    "[data-lanstage-storage-test]": test,
    "[data-lanstage-storage-save]": save,
    "[data-lanstage-storage-answer]": answer,
    "[data-lanstage-storage-kind]:checked": radios.find((r) => r.checked) ?? null,
  })[sel];
globalThis.document = { querySelector: (sel) => (sel === "[data-lanstage-storage]" ? form : null) };
globalThis.FormData = class {
  constructor(f) {
    assert.equal(f, form);
    return Object.entries(values);
  }
};
const posted = [];
let reply = { ok: true, html: "<div>Test passed</div>" };
globalThis.fetch = async (url, init) => {
  posted.push([url, init.headers.accept, String(init.body)]);
  return { json: async () => reply };
};

await import(pathToFileURL(process.argv[2]).href);
const typed = (key, value) => {
  values[key] = value;
  form.dispatchEvent(new Event("input"));
};
const press = async () => {
  test.dispatchEvent(Object.assign(new Event("click"), { preventDefault() {} }));
  await new Promise((done) => setTimeout(done, 0));
};

assert.equal(fields.hidden, true, "the platform hides the bucket's fields");
assert.equal(save.disabled, false, "the platform saves without a test");
typed("storage_kind", "s3");
assert.equal(fields.hidden, false);
assert.equal(save.disabled, true, "a bucket waits for a test");
typed("secret", "typed-secret");
await press();
assert.deepEqual(posted[0].slice(0, 2), ["/admin/event/storage/test", "application/json"]);
assert.match(posted[0][2], /secret=typed-secret/);
assert.equal(answer.innerHTML, "<div>Test passed</div>");
assert.equal(save.disabled, false, "a passed test opens Save");
typed("endpoint", "https://other.example.test");
assert.equal(save.disabled, true, "an edit after the test closes Save again");
reply = { ok: false, html: "<div>Test failed</div>" };
await press();
assert.equal(save.disabled, true, "a failed test keeps Save closed");
assert.equal(values.secret, "typed-secret", "the secret stays in its field");
console.log("ok");
