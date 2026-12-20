// Tests of demo-stack.yml's `demo-stack (screenshots)` job (#1156, docs/ci.md#demo-stack): the
// merge of the shards' PNGs into `demo-screenshots` survives "Re-run failed jobs" of one shard,
// and a fresh run whose shards all passed with no PNG still fails. Text, not a YAML parser, as in
// ci-umbrella.mjs: it runs on a bare node with no install.
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const WORKFLOW = readFileSync(new URL("../workflows/demo-stack.yml", import.meta.url), "utf8");

// The block of a top-level job: from `  <id>:` to the next job.
function jobBlock(id) {
  const block = WORKFLOW.split(/^jobs:\s*$/m)[1].split(new RegExp(`^  ${id}:\\s*$`, "m"))[1];
  assert.ok(block, `no job ${id} in demo-stack.yml`);
  return block.split(/^  [\w-]+:\s*$/m)[0];
}

// A step of a job, from its `- name:` (or `- if:` / `- uses:`) to the next step.
function stepOf(job, first) {
  const steps = jobBlock(job).split(/^      - /m).slice(1);
  const step = steps.find((s) => s.startsWith(first));
  assert.ok(step, `no step starting "${first}" in job ${job}`);
  return step;
}

// The step's `run: |` script, de-indented.
function runScript(step) {
  const lines = step.split("\n");
  const at = lines.findIndex((l) => /^ +run: \|\s*$/.test(l));
  assert.ok(at >= 0, "the step has no run: | script");
  const body = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() && !line.startsWith("          ")) break;
    body.push(line.slice(10));
  }
  return body.join("\n");
}

// Runs the count step with a stand-in `gh` whose artifact list of the run is `names`.
function countStep({ names, shots }) {
  const dir = mkdtempSync(join(tmpdir(), "lanstage-shots-merge-"));
  try {
    const gh = join(dir, "gh");
    writeFileSync(gh, `#!/bin/sh\nprintf '%s' "$FAKE_NAMES"\n`);
    chmodSync(gh, 0o755);
    const output = join(dir, "output");
    writeFileSync(output, "");
    const script = runScript(stepOf("screenshots", "name: The shards' artifacts"));
    // demo-stack.yml's `defaults: run: shell: bash` runs steps with pipefail (#1358).
    const run = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
      encoding: "utf8",
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        FAKE_NAMES: names.join("\n"),
        GITHUB_OUTPUT: output,
        REPO: "o/r",
        RUN_ID: "1",
        SHOTS: shots,
      },
    });
    return { status: run.status, stdout: run.stdout, output: readFileSync(output, "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the merge keeps the shards' artifacts while a shard failed, so a rerun of it merges every shard", () => {
  // Deleting them after a failed shard left a rerun only the rerun shard's PNGs, or none at all,
  // which failed the job (#1156). The merge lists the newest artifact of each name across the
  // run's attempts, so the kept ones and the rerun shard's new one make the whole set.
  const merge = stepOf("screenshots", "if: steps.found.outputs.count != '0'");
  assert.match(merge, /uses: actions\/upload-artifact\/merge@v4/);
  assert.match(merge, /^ +delete-merged: \$\{\{ needs\.shots\.result == 'success' \}\}\s*$/m);
});

test("a fresh run whose shards all passed and uploaded nothing fails", () => {
  const run = countStep({ names: ["demo-stack-logs-soak"], shots: "success" });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /::error::the shards passed but none uploaded a screenshot/);
  assert.match(run.output, /^count=0$/m);
});

test("a run whose shards failed before any PNG warns and skips the merge", () => {
  const run = countStep({ names: [], shots: "failure" });
  assert.equal(run.status, 0);
  assert.match(run.stdout, /::warning::no shard uploaded a screenshot/);
  assert.match(run.output, /^count=0$/m);
});

test("a rerun of a shard that takes no PNG counts the earlier attempt's shard artifacts", () => {
  const run = countStep({
    names: [
      "demo-screenshots",
      "demo-stack-logs-shots-guard-2",
      "demo-screenshots-studio",
      "demo-screenshots-screens-1",
    ],
    shots: "success",
  });
  assert.equal(run.status, 0);
  assert.match(run.output, /^count=2$/m);
});
