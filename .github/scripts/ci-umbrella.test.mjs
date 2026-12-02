// Tests of ci-umbrella.mjs (docs/ci.md, Checks): the `CI` check passes only when every job of
// ci.yml passed or was skipped on purpose, and it needs every job, so a new one cannot slip past.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { failures, jobIds, needsOf } from "./ci-umbrella.mjs";

const WORKFLOW = readFileSync(new URL("../workflows/ci.yml", import.meta.url), "utf8");
const job = (result, outputs = {}) => ({ result, outputs });
const allPassed = () => ({
  "package-kit": job("success"),
  "module-list": job("success", { modules: '["modules/hello"]' }),
  module: job("success"),
  modules: job("success"),
});

test("ci.yml has a job whose check name is exactly CI, run even when a job before it fails", () => {
  assert.match(WORKFLOW, /\n  ci:\n    name: CI\n/);
  assert.match(WORKFLOW, /\n  ci:\n(    .*\n|\n)*?    if: always\(\)\n/);
});

test("the CI job needs every other job of ci.yml", () => {
  const others = jobIds(WORKFLOW).filter((id) => id !== "ci");
  assert.ok(others.length >= 14, `found only ${others.length} jobs: ${others}`);
  assert.deepEqual([...needsOf(WORKFLOW, "ci")].sort(), others.sort());
});

test("every job passed: no failure", () => {
  assert.deepEqual(failures(allPassed()), []);
});

test("a failed, cancelled or skipped job fails the check, named with its result", () => {
  for (const result of ["failure", "cancelled", "skipped"]) {
    const needs = { ...allPassed(), naming: job(result) };
    assert.deepEqual(failures(needs), [`naming: ${result}`]);
  }
});

test("the module jobs may be skipped only when no module has checks", () => {
  const none = { ...allPassed(), "module-list": job("success", { modules: "[]" }), module: job("skipped") };
  assert.deepEqual(failures(none), []);
  const some = { ...allPassed(), module: job("skipped") };
  assert.deepEqual(failures(some), ["module: skipped"]);
});

test("no job at all is a failure, not a pass", () => {
  assert.equal(failures({}).length, 1);
});
