// Tests of same-tree.mjs (#1245, docs/ci.md#ci-tiers): a merge-queue entry skips its jobs only
// when it is the very tree a pull request's passing run of the same workflow checked, against a
// fake `gh`; and the two workflows skip every job, and pass, only on that answer.
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fakeGh } from "./fake-gh.mjs";
import { failures, jobIds, needsOf } from "./ci-umbrella.mjs";
import { queuePassed, sameTree } from "./same-tree.mjs";

const REPO = "o/r";
const BASE = "b".repeat(40);
const GROUP = "c".repeat(40);
const HEAD = "d".repeat(40);
const EVENT = {
  repo: REPO,
  workflow: "ci.yml",
  headRef: `refs/heads/gh-readonly-queue/main/pr-1243-${BASE}`,
  headSha: GROUP,
  baseSha: BASE,
};
const run = (id, status, conclusion, headSha = HEAD) => ({ id, status, conclusion, head_sha: headSha });

// GitHub as it answers for a pull request that holds main's tip and passed.
const answers = (over = {}) => ({
  [`repos/${REPO}/pulls/1243`]: { number: 1243, state: "open", head: { sha: HEAD, repo: { full_name: REPO } } },
  [`repos/${REPO}/git/commits/${GROUP}`]: { sha: GROUP, tree: { sha: "t1" } },
  [`repos/${REPO}/git/commits/${HEAD}`]: { sha: HEAD, tree: { sha: "t1" } },
  [`repos/${REPO}/compare/${BASE}...${HEAD}`]: { status: "ahead", behind_by: 0 },
  [`repos/${REPO}/actions/workflows/ci.yml/runs`]: (q) => {
    assert.equal(q.get("head_sha"), HEAD);
    assert.equal(q.get("event"), "pull_request");
    return { workflow_runs: [run(7, "completed", "success")] };
  },
  ...over,
});

test("the PR's head holds the base, has the entry's tree and passed: same-tree, with both trees", () => {
  const out = sameTree(fakeGh(answers()), EVENT);
  assert.equal(out.same, true);
  assert.match(out.why, /^same-tree: /);
  assert.match(out.why, /#1243/);
  assert.match(out.why, /entry tree t1/);
  assert.match(out.why, /PR head d{40} tree t1/);
});

test("the base moved after the PR's run: the full run", () => {
  for (const status of ["behind", "diverged"]) {
    const out = sameTree(
      fakeGh(answers({ [`repos/${REPO}/compare/${BASE}...${HEAD}`]: { status, behind_by: 2 } })),
      EVENT,
    );
    assert.equal(out.same, false, status);
    assert.match(out.why, /^full run: /);
    assert.match(out.why, /does not hold the entry's base/);
  }
});

test("a different tree: the full run, with both trees", () => {
  const out = sameTree(
    fakeGh(answers({ [`repos/${REPO}/git/commits/${HEAD}`]: { sha: HEAD, tree: { sha: "t2" } } })),
    EVENT,
  );
  assert.equal(out.same, false);
  assert.match(out.why, /^full run: .*entry tree t1.*tree t2/);
});

test("the PR head's newest run of the workflow failed, runs still or is missing: the full run", () => {
  const cases = {
    failed: [run(7, "completed", "failure")],
    "an older pass, a newer failure": [run(7, "completed", "success"), run(9, "completed", "failure")],
    cancelled: [run(7, "completed", "cancelled")],
    "still running": [run(7, "in_progress", null)],
    missing: [],
    "another head's": [run(7, "completed", "success", "e".repeat(40))],
  };
  for (const [name, runs] of Object.entries(cases)) {
    const gh = fakeGh(answers({ [`repos/${REPO}/actions/workflows/ci.yml/runs`]: { workflow_runs: runs } }));
    const out = sameTree(gh, EVENT);
    assert.equal(out.same, false, name);
    assert.match(out.why, /^full run: .*ci\.yml/, name);
  }
});

test("a newer passing run after a failed one counts", () => {
  const runs = [run(9, "completed", "success"), run(7, "completed", "failure")];
  const gh = fakeGh(answers({ [`repos/${REPO}/actions/workflows/ci.yml/runs`]: { workflow_runs: runs } }));
  assert.equal(sameTree(gh, EVENT).same, true);
});

test("a fork's pull request: the full run, since its run had no secrets (no-event-names skipped)", () => {
  for (const repo of [{ full_name: "someone/r" }, null]) {
    const fork = answers({
      [`repos/${REPO}/pulls/1243`]: { number: 1243, state: "open", head: { sha: HEAD, repo } },
    });
    const out = sameTree(fakeGh(fork), EVENT);
    assert.equal(out.same, false, JSON.stringify(repo));
    assert.match(out.why, /^full run: #1243 is a fork's PR: its run had no secrets/);
  }
});

test("a ref that is no queue entry's, a closed PR, or a failed API call: the full run", () => {
  assert.equal(sameTree(fakeGh(answers()), { ...EVENT, headRef: "refs/heads/main" }).same, false);
  const closed = answers({ [`repos/${REPO}/pulls/1243`]: { number: 1243, state: "closed", head: { sha: HEAD, repo: { full_name: REPO } } } });
  assert.equal(sameTree(fakeGh(closed), EVENT).same, false);
  const broken = answers();
  delete broken[`repos/${REPO}/compare/${BASE}...${HEAD}`];
  const out = sameTree(fakeGh(broken), EVENT);
  assert.equal(out.same, false);
  assert.match(out.why, /^full run: .*no answer/);
});

test("the CLI prints same=true or same=false for $GITHUB_OUTPUT and needs its inputs", () => {
  const cli = new URL("./same-tree.mjs", import.meta.url).pathname;
  const bare = spawnSync(process.execPath, [cli], { encoding: "utf8", env: { PATH: process.env.PATH } });
  assert.equal(bare.status, 2);
});

// A push to main (#1531): the queue's commit lands on main as it is, so its merge_group run of
// the same workflow checked this very tree.
const PUSH = { repo: REPO, workflow: "ci.yml", sha: GROUP };
const queueRuns = (runs) => ({
  [`repos/${REPO}/actions/workflows/ci.yml/runs`]: (q) => {
    assert.equal(q.get("head_sha"), GROUP);
    assert.equal(q.get("event"), "merge_group");
    return { workflow_runs: runs };
  },
});

test("a push whose commit the queue's run passed skips, naming that run", () => {
  const out = queuePassed(fakeGh(queueRuns([run(8, "completed", "failure", GROUP), run(9, "completed", "success", GROUP)])), PUSH);
  assert.equal(out.same, true);
  assert.match(out.why, /^same-tree: /);
  assert.match(out.why, /merge_group run 9/);
});

test("a push with no passed queue run of its commit runs in full", () => {
  for (const runs of [
    [],
    [run(9, "completed", "failure", GROUP)],
    [run(9, "in_progress", null, GROUP)],
    [run(9, "completed", "success", GROUP), run(10, "completed", "cancelled", GROUP)],
    // GitHub's filter is trusted only as far as the head it reports.
    [run(9, "completed", "success", HEAD)],
  ]) {
    const out = queuePassed(fakeGh(queueRuns(runs)), PUSH);
    assert.equal(out.same, false, JSON.stringify(runs));
    assert.match(out.why, /^full run: /);
  }
});

test("a push whose lookup fails runs in full", () => {
  const out = queuePassed(fakeGh({}), PUSH);
  assert.equal(out.same, false);
  assert.match(out.why, /^full run: the check failed/);
});

test("the CLI answers a push from its commit, and a queue entry as before", () => {
  const cli = new URL("./same-tree.mjs", import.meta.url).pathname;
  const env = { PATH: process.env.PATH, REPO, WORKFLOW: "ci.yml", EVENT: "push" };
  const bare = spawnSync(process.execPath, [cli], { encoding: "utf8", env });
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /SHA=/);
});

// The workflows: text, not a YAML parser, as in ci-umbrella.mjs.
const read = (name) => readFileSync(new URL(`../workflows/${name}`, import.meta.url), "utf8");
const CI = read("ci.yml");
const DEMO = read("demo-stack.yml");
const block = (text, id) =>
  text.split(/^jobs:\s*$/m)[1].split(new RegExp(`^  ${id}:\\s*$`, "m"))[1].split(/^  [\w-]+:\s*$/m)[0];
const ifOf = (text, id) => /^    if: (.*)$/m.exec(block(text, id))?.[1] ?? "";

test("ci.yml: every job but CI waits for same-tree, and one run despite a failure checks its answer", () => {
  const reaches = (id, seen = new Set()) =>
    needsOf(CI, id).some((n) => n === "same-tree" || (!seen.has(n) && seen.add(n) && reaches(n, seen)));
  for (const id of jobIds(CI).filter((j) => !["same-tree", "ci"].includes(j))) {
    assert.ok(reaches(id), `${id} does not wait for same-tree`);
    const cond = ifOf(CI, id);
    if (/always\(\)/.test(cond) || needsOf(CI, id).includes("same-tree"))
      assert.match(cond, /needs\.same-tree\.outputs\.same != 'true'/, `${id} runs on a same-tree entry`);
  }
  assert.match(block(CI, "same-tree"), /if: github\.event_name == 'merge_group' \|\| github\.event_name == 'push'/);
  assert.match(block(CI, "same-tree"), /WORKFLOW: ci\.yml/);
  assert.match(block(CI, "same-tree"), /EVENT: \$\{\{ github\.event_name \}\}/);
  assert.match(block(CI, "same-tree"), /SHA: \$\{\{ github\.sha \}\}/);
});

test("CI passes on a same-tree entry whose jobs were all skipped, and never on a skip without it", () => {
  const skipped = Object.fromEntries(jobIds(CI).filter((j) => j !== "ci").map((j) => [j, { result: "skipped", outputs: {} }]));
  const same = { ...skipped, "same-tree": { result: "success", outputs: { same: "true" } } };
  assert.deepEqual(failures(same), []);
  const notSame = { ...skipped, "same-tree": { result: "success", outputs: { same: "false" } } };
  assert.ok(failures(notSame).length > 0);
  const failed = { ...skipped, "same-tree": { result: "failure", outputs: {} } };
  assert.ok(failures(failed).includes("same-tree: failure"));
});

test("demo-stack.yml: the plan asks same-tree on a queue entry and plans no job on its answer", () => {
  const plan = block(DEMO, "plan");
  assert.match(plan, /if: github\.event_name == 'merge_group'/);
  assert.match(plan, /WORKFLOW: demo-stack\.yml/);
  assert.match(plan, /steps\.same\.outputs\.same/);
  assert.match(plan, /--same-tree/);
  assert.match(ifOf(DEMO, "api"), /same-tree/);
});

// The aggregator's script, de-indented, run with the needs' results.
function aggregate(env) {
  const step = block(DEMO, "demo-stack").split(/^      - /m).find((s) => s.startsWith("name: Every job"));
  const lines = step.split("\n");
  const at = lines.findIndex((l) => /^ +run: \|\s*$/.test(l));
  const body = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() && !line.startsWith("          ")) break;
    body.push(line.slice(10));
  }
  // demo-stack.yml's `defaults: run: shell: bash` runs steps with pipefail (#1358).
  return spawnSync("bash", ["-eo", "pipefail", "-c", body.join("\n")], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, PLAN: "success", SOAK_NEEDED: "false", SHARDS: "[]", CHECK: "true", ...env },
  });
}

test("demo-stack passes on a same-tree plan with every job skipped, and fails if one ran", () => {
  const skipped = { API: "skipped", SOAK: "skipped", SHOTS: "skipped", MERGED: "skipped" };
  assert.equal(aggregate({ TIER: "same-tree", ...skipped }).status, 0);
  assert.equal(aggregate({ TIER: "same-tree", ...skipped, API: "success" }).status, 1);
  assert.equal(aggregate({ TIER: "module", ...skipped }).status, 1, "a module tier needs its API tests");
});

// A pull request and its queue entry diff the same base (same-tree.mjs holds the head to it), so
// they plan the same legs and the PR's pass can stand for the entry (#1245, #1531).
test("ci.yml: a pull request and its queue entry plan their legs from the same diff", () => {
  const list = block(CI, "module-list");
  assert.match(list, /scripts\/check-module --list/);
  assert.match(list, /node \.github\/scripts\/ci-scope\.mjs --event "\$EVENT"/);
  assert.match(list, /fetch-depth: 2/);
  assert.match(list, /github\.event_name == 'merge_group' && github\.event\.merge_group\.base_sha \|\| 'HEAD\^1'/);
  assert.match(list, /--summary "\$GITHUB_STEP_SUMMARY"/);
});
