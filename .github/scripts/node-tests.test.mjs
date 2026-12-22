// `ci-scripts (self-test)` runs every `node --test` file outside the modules and packages
// (docs/ci.md, ci-scripts; #1421): a file its patterns miss runs on no push, as seven did.
// The modules' and packages' tests run in their own check commands, so they are left out here.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { matchesGlob } from "node:path";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const WORKFLOW = readFileSync(new URL(".github/workflows/ci.yml", root), "utf8");

function nodeTestArgs() {
  const line = WORKFLOW.split("\n").find((l) => /^\s+run: node --test /.test(l));
  assert.ok(line, "ci.yml has no `run: node --test` step");
  return line.trim().replace(/^run: node --test /, "").split(/\s+/);
}

test("the step quotes its patterns, so Node expands them and `**` reaches every folder", () => {
  // Unquoted, bash expands them first, and without globstar `**` is one folder deep.
  for (const arg of nodeTestArgs()) assert.match(arg, /^'[^']+'$/, arg);
});

test("every node --test file outside modules/ and packages/ matches one of the step's patterns", () => {
  const patterns = nodeTestArgs().map((a) => a.slice(1, -1));
  const files = execFileSync("git", ["ls-files", "*.test.mjs"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((f) => f && !/^(modules|packages)\//.test(f));
  assert.ok(files.includes("docs/design/theme-studio/pack.test.mjs"), `found ${files}`);
  assert.ok(files.includes(".github/scripts/node-tests.test.mjs"), `found ${files}`);
  const missed = files.filter((f) => !patterns.some((p) => matchesGlob(f, p)));
  assert.deepEqual(missed, [], `no CI job runs these; patterns: ${patterns.join(" ")}`);
});
