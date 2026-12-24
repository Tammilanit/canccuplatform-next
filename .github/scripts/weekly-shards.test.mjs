// Tests of weekly-shards.mjs (docs/ci.md#weekly, #1550): the weekly screens' jobs, one per
// demo-stack shard and side, and that weekly.yml runs one `screens` job each and compares them all.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { shardsOf } from "./weekly-shards.mjs";

const SCRIPT = new URL("weekly-shards.mjs", import.meta.url).pathname;
const WEEKLY = readFileSync(new URL("../workflows/weekly.yml", import.meta.url), "utf8");

// The book's shards as scripts/demo-stack-plan.mjs names them (`--event workflow_dispatch --book`).
const BOOK = "--strips --book";
const HEAD = [
  { shard: "pages", groups: "admin,agenda,notify,theming,moments,bot", select: BOOK },
  { shard: "screens-1", groups: "screens", select: `${BOOK} --part 1/2` },
  { shard: "screens-2", groups: "screens", select: `${BOOK} --part 2/2` },
  { shard: "guard-1", groups: "guard", select: `${BOOK} --part 1/2` },
  { shard: "guard-2", groups: "guard", select: `${BOOK} --part 2/2` },
  { shard: "fit", groups: "fit", select: BOOK },
];
// The same plan for the step tag (`--known-at`), whose scripts know no guard: the planner drops it.
const BASE = HEAD.filter((s) => s.groups !== "guard");

test("the book: one job per shard and side, the head's every shard, each with the plan's choice", () => {
  const got = shardsOf({ event: "schedule", head: HEAD, base: BASE });
  const head = got.filter((s) => s.side === "head");
  assert.deepEqual(head, HEAD.map((s) => ({ side: "head", ...s })));
  // The base keeps the book's options: its tag's scripts take them as this commit's do.
  const base = got.filter((s) => s.side === "base");
  assert.deepEqual(base.map((s) => [s.shard, s.select]), [
    ["pages", BOOK],
    ["screens-1", `${BOOK} --part 1/2`],
    ["screens-2", `${BOOK} --part 2/2`],
  ]);
});

test("the base takes no guard and no fit sweep: they take no shot for screen-diff to compare", () => {
  const base = shardsOf({ event: "workflow_dispatch", head: [], base: HEAD }).map((s) => s.shard);
  assert.deepEqual(base, ["pages", "screens-1", "screens-2"]);
  const mixed = [{ shard: "x", groups: "admin,guard,fit", select: "" }];
  assert.deepEqual(shardsOf({ event: "schedule", head: [], base: mixed }).map((s) => s.groups), ["admin"]);
});

test("a pull request's base takes its shard's groups whole: of the choice, only the cut into parts", () => {
  const head = [
    { shard: "screens-1", groups: "screens", select: "--themes esports --strips --part 1/2" },
    { shard: "screens", groups: "screens", select: "--themes esports --shots pulse-esports-1920x1080" },
    { shard: "pages", groups: "admin", select: "--themes esports" },
  ];
  const got = shardsOf({ event: "pull_request", head, base: head });
  assert.deepEqual(
    got.filter((s) => s.side === "base").map((s) => s.select),
    ["--part 1/2", "", ""],
    "the tag's scripts may not know this commit's shot names",
  );
  assert.deepEqual(got.filter((s) => s.side === "head").map((s) => s.select), head.map((s) => s.select));
});

test("the CLI reads both plans' shards= lines and prints screens= and the jobs for $GITHUB_OUTPUT", () => {
  const dir = mkdtempSync(join(tmpdir(), "lanstage-weekly-shards-"));
  const plan = (shards) => `tier=full\ngroups=x\nshards=${JSON.stringify(shards)}\n`;
  const run = (event, head, base) => {
    writeFileSync(join(dir, "head"), plan(head));
    writeFileSync(join(dir, "base"), plan(base));
    const args = [SCRIPT, "--event", event, "--head", join(dir, "head"), "--base", join(dir, "base")];
    return execFileSync(process.execPath, args, { encoding: "utf8" });
  };
  try {
    const out = run("schedule", HEAD, BASE);
    assert.match(out, /^screens=true$/m);
    const jobs = JSON.parse(/^shards=(.*)$/m.exec(out)[1]);
    assert.equal(jobs.length, HEAD.length + 3);
    // A pull request whose changes take no screenshot group: no job, and the matrix is never empty.
    assert.equal(run("pull_request", [], []), "screens=false\nshards=[]\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A job's block of weekly.yml: from its `  <name>:` line to the next line at the jobs' indent.
const job = (name) => {
  const m = new RegExp(`\\n  ${name}:\\n((?:(?:    .*)?\\n)+)`).exec(WEEKLY);
  assert.ok(m, `weekly.yml has the job ${name}`);
  return m[1];
};

test("weekly.yml plans the shards in scope, on every event, from each side's planner", () => {
  const scope = job("scope");
  assert.doesNotMatch(scope, /^    if:/m, "the scope runs on every event");
  assert.match(scope, /shards: \$\{\{ steps\.shards\.outputs\.shards \}\}/);
  assert.match(scope, /tag: \$\{\{ steps\.shards\.outputs\.tag \}\}/);
  assert.match(scope, /demo-stack-plan\.mjs "\$\{args\[@\]\}" --known-at "\$tag"/);
  assert.match(scope, /node \.github\/scripts\/weekly-shards\.mjs/);
});

test("weekly.yml runs one screens job per shard, each within an hour, and screen-diff compares them all", () => {
  const screens = job("screens");
  assert.match(screens, /name: screens \(\$\{\{ matrix\.side \}\} \$\{\{ matrix\.shard \}\}\)/);
  assert.match(screens, /include: \$\{\{ fromJSON\(needs\.scope\.outputs\.shards\) \}\}/);
  assert.match(screens, /if: \$\{\{ !cancelled\(\) && needs\.scope\.outputs\.screens == 'true' \}\}/);
  const minutes = Number(/timeout-minutes: (\d+)/.exec(screens)?.[1]);
  assert.ok(minutes > 0 && minutes <= 60, `a shard's limit is at most 60 minutes, not ${minutes}`);
  assert.match(screens, /name: weekly-screenshots-\$\{\{ matrix\.side \}\}-\$\{\{ matrix\.shard \}\}/);
  const diff = job("screen-diff");
  // A shard cut at its limit leaves the others' shots: the diff still compares what was taken.
  assert.match(diff, /if: \$\{\{ !cancelled\(\) && needs\.screens\.result != 'skipped' \}\}/);
  for (const side of ["base", "head"]) {
    assert.match(diff, new RegExp(`pattern: weekly-screenshots-${side}-\\*\\n +merge-multiple: true\\n +path: ${side}\\n`));
  }
  assert.match(job("report"), /needs: \[scope, /, "a planner that fails files its issue");
});
