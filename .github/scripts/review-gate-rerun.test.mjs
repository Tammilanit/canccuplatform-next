// Tests of review-gate.yml's re-run step (docs/ci.md#review-gate) under the shell the workflow
// gives it, `bash -eo pipefail` (#1358): a failed listing of the runs is tried again, and a
// listing that keeps failing fails the step instead of passing as "no run yet".
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const GATE = readFileSync(new URL("../workflows/review-gate.yml", import.meta.url), "utf8");
const HEAD = "a".repeat(40);

/** The `run: |` script of the step `name`, unindented. */
function stepScript(name) {
  const m = new RegExp(`\\n      - name: ${name}\\n(?:        (?!run:).*\\n)*        run: \\|\\n((?:(?:          .*)?\\n)+)`).exec(GATE);
  assert.ok(m, `review-gate.yml has the step ${name} with a run: | script`);
  return m[1].replace(/^ {10}/gm, "");
}

/**
 * Runs the re-run step with a fake `gh` whose first `failures` listings of the runs exit 1 (a 502,
 * say) and whose later ones list `runs`; `sleep` returns at once.
 */
function rerunStep(failures, runs) {
  const dir = mkdtempSync(join(tmpdir(), "lanstage-gate-rerun-"));
  try {
    const bin = join(dir, "bin");
    mkdirSync(bin);
    writeFileSync(join(dir, "runs.json"), JSON.stringify({ workflow_runs: runs }));
    writeFileSync(
      join(bin, "gh"),
      `#!/usr/bin/env bash
case "$*" in
  *pulls/7*) echo "${HEAD} feature o/r" ;;
  *review-gate.yml/runs*)
    n=$(( $(cat "${dir}/calls" 2>/dev/null || echo 0) + 1 )); echo "$n" > "${dir}/calls"
    [ "$n" -le ${failures} ] && { echo "HTTP 502" >&2; exit 1; }
    cat "${dir}/runs.json" ;;
  *) echo "$*" >> "${dir}/writes" ;;
esac
`,
    );
    writeFileSync(join(bin, "sleep"), "#!/usr/bin/env bash\nexit 0\n");
    for (const f of ["gh", "sleep"]) chmodSync(join(bin, f), 0o755);
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, GH_TOKEN: "x", REPO: "o/r", PR: "7" };
    // review-gate.yml's `defaults: run: shell: bash`, as GitHub runs it
    const out = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", stepScript("Re-run review-gate on the PR head")], {
      env,
      encoding: "utf8",
    });
    const calls = Number(readFileSync(join(dir, "calls"), "utf8"));
    return { status: out.status, stdout: out.stdout, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a listing that fails at first is tried again", () => {
  const out = rerunStep(2, []);
  assert.equal(out.calls, 3);
  assert.equal(out.status, 0);
  assert.match(out.stdout, /No review-gate run for aaaaaaa yet/);
});

test("an empty list is not busy: no run yet is said at once, not after every try (#1588)", () => {
  const out = rerunStep(0, []);
  assert.equal(out.calls, 1);
  assert.equal(out.status, 0);
  assert.match(out.stdout, /No review-gate run for aaaaaaa yet/);
});

test("a listing that keeps failing fails the step, not as 'no run yet'", () => {
  const out = rerunStep(99, []);
  assert.equal(out.calls, 30, "every try is used");
  assert.equal(out.status, 1);
  assert.match(out.stdout, /::error title=review-gate::could not list/);
  assert.doesNotMatch(out.stdout, /No review-gate run/);
});

test("a finished run after a failed listing is re-run", () => {
  const run = { id: 11, status: "completed", head_branch: "feature", head_repository: { full_name: "o/r" }, pull_requests: [] };
  const out = rerunStep(1, [run]);
  assert.equal(out.calls, 2);
  assert.equal(out.status, 0);
  assert.match(out.stdout, /Re-ran review-gate run 11 for aaaaaaa/);
});
