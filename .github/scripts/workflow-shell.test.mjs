// Tests of workflow-shell.mjs (docs/ci.md, ci-scripts): every workflow runs its steps in bash with
// pipefail by default, and no step or job picks a shell without it (#1358).
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { problems, repoFiles } from "./workflow-shell.mjs";

const WITH_DEFAULT = `name: x
on: push
defaults:
  run:
    shell: bash
jobs:
  a:
    runs-on: ubuntu-latest
    steps:
      - run: echo hi
`;

test("every workflow and composite action of the repo passes", () => {
  const files = repoFiles();
  assert.ok(files.filter((f) => f.kind === "workflow").length >= 6, `found ${files.map((f) => f.path)}`);
  assert.ok(files.some((f) => f.kind === "action"));
  for (const { path, kind } of files) {
    assert.deepEqual(problems(readFileSync(path, "utf8"), kind), [], path);
  }
});

test("a workflow with the bash default passes", () => {
  assert.deepEqual(problems(WITH_DEFAULT, "workflow"), []);
});

test("a workflow without the default fails", () => {
  const text = WITH_DEFAULT.replace("defaults:\n  run:\n    shell: bash\n", "");
  assert.equal(problems(text, "workflow").length, 1);
  assert.match(problems(text, "workflow")[0], /defaults: run: shell: bash/);
});

test("a default of another shell, or one only inside a job, does not count", () => {
  assert.equal(problems(WITH_DEFAULT.replace("    shell: bash\n", "    shell: sh\n"), "workflow").length, 2);
  const jobOnly = WITH_DEFAULT.replace("defaults:\n  run:\n    shell: bash\n", "").replace(
    "    runs-on:",
    "    defaults:\n      run:\n        shell: bash\n    runs-on:",
  );
  assert.equal(problems(jobOnly, "workflow").length, 1);
});

test("a default with a working directory beside it, or a trailing comment, still counts", () => {
  const text = WITH_DEFAULT.replace("    shell: bash\n", "    working-directory: x\n    shell: bash  # pipefail\n");
  assert.deepEqual(problems(text, "workflow"), []);
});

test("a step or job that picks a bash without pipefail, or another shell, fails", () => {
  for (const shell of ["bash -e {0}", "sh", "bash --noprofile --norc {0}", "python", "pwsh"]) {
    const text = WITH_DEFAULT.replace("      - run: echo hi\n", `      - run: echo hi\n        shell: ${shell}\n`);
    const found = problems(text, "workflow");
    assert.equal(found.length, 1, shell);
    assert.match(found[0], /line 11: shell: /);
  }
});

test("a step that picks bash, or a bash with pipefail, passes", () => {
  for (const shell of ["bash", "bash  # comment", "bash -eo pipefail {0}", "bash --noprofile --norc -e -o pipefail {0}"]) {
    const text = WITH_DEFAULT.replace("      - run: echo hi\n", `      - run: echo hi\n        shell: ${shell}\n`);
    assert.deepEqual(problems(text, "workflow"), [], shell);
  }
});

test("a composite action needs no default, but its steps' shells are checked", () => {
  const action = "runs:\n  using: composite\n  steps:\n    - run: echo hi\n      shell: bash\n";
  assert.deepEqual(problems(action, "action"), []);
  assert.equal(problems(action.replace("shell: bash", "shell: sh"), "action").length, 1);
});

// GitHub's own command lines (docs: workflow syntax, jobs.<job_id>.steps[*].shell): a step with no
// shell runs `bash -e {0}`, one with `shell: bash` runs `bash --noprofile --norc -eo pipefail {0}`.
test("`false | tee x` passes under GitHub's implicit shell and fails under the bash default", () => {
  const dir = mkdtempSync(join(tmpdir(), "workflow-shell-"));
  try {
    const script = join(dir, "step.sh");
    writeFileSync(script, `false | tee ${JSON.stringify(join(dir, "x"))}\n`);
    const run = (args) => spawnSync("bash", [...args, script]).status;
    assert.equal(run(["-e"]), 0, "the implicit shell hides the failure");
    assert.notEqual(run(["--noprofile", "--norc", "-eo", "pipefail"]), 0, "shell: bash fails the step");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
