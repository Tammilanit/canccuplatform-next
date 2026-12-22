// scripts/check-ci-doc (#1403): the parsers, and the check itself run on fixture repos (a job
// renamed, a `needs:` dropped, another job marked required) and on this repo.
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkRows, jobs } from "./check-ci-doc.mjs";

const CHECK = fileURLToPath(new URL("check-ci-doc", import.meta.url));
const ROOT = fileURLToPath(new URL("..", import.meta.url));

test("jobs: name or id, needs in all three forms, inline matrix lists expanded", () => {
  const text = [
    "on: push",
    "jobs:",
    "  plain:",
    "    runs-on: ubuntu-latest",
    "  named:",
    "    name: 'a check'",
    "    needs: plain",
    "    steps:",
    "      - name: not a job name",
    "  listed:",
    "    name: lint (${{ matrix.package }})",
    "    needs: [plain, named]",
    "    strategy:",
    "      matrix:",
    "        package: [kit-ts, kit-py]",
    "  computed:",
    "    name: module (${{ matrix.module }})",
    "    needs:",
    "      - listed",
    "      - named",
    "    strategy:",
    "      matrix:",
    "        module: ${{ fromJSON(needs.list.outputs.modules) }}",
    "",
  ].join("\n");
  assert.deepEqual(jobs(text), [
    { id: "plain", names: ["plain"], needs: [] },
    { id: "named", names: ["a check"], needs: ["plain"] },
    { id: "listed", names: ["lint (kit-ts)", "lint (kit-py)"], needs: ["plain", "named"] },
    { id: "computed", names: ["module (<module>)"], needs: ["listed", "named"] },
  ]);
});

test("jobs: a block list at the key's own indent, and comments after the needs", () => {
  const text = [
    "jobs:",
    "  a:",
    "    runs-on: ubuntu-latest",
    "  b:",
    "    needs: a # the build",
    "  c:",
    "    needs: [a, b] # both",
    "  d:",
    "    needs:",
    "    - a",
    "    - c # last",
    "    steps:",
    "      - run: true",
    "",
  ].join("\n");
  assert.deepEqual(
    jobs(text).map((j) => j.needs),
    [[], ["a"], ["a", "b"], ["a", "c"]],
  );
});

test("run through a symlinked checkout, the check still runs", () => {
  const dir = mkdtempSync(join(tmpdir(), "check-ci-doc-link-"));
  try {
    symlinkSync(join(ROOT, "scripts"), join(dir, "link"));
    const r = spawnSync(join(dir, "link", "check-ci-doc"), [join(dir, "nowhere")], { encoding: "utf8" });
    assert.equal(r.status, 2, r.stdout + r.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("checkRows: check, workflow, required and needs; another shape is reported", () => {
  const doc = [
    "## Checks",
    "| Check | Workflow | When | Required | Needs | What it does |",
    "|---|---|---|---|---|---|",
    "| `CI` | `ci.yml` | every run | yes | `a`, `module (<name>)` | All of ci.yml. |",
    "| `a` | `ci.yml` | every run | no | — | One job. |",
    "| naming | ci.yml | every run | no | — | No backticks. |",
    "",
    "## Next",
    "| `other` | `x.yml` | every run | no | — | Another table. |",
  ].join("\n");
  assert.deepEqual(checkRows(doc), [
    { name: "CI", workflow: "ci.yml", required: true, needs: ["a", "module (<name>)"] },
    { name: "a", workflow: "ci.yml", required: false, needs: [] },
    { bad: "| naming | ci.yml | every run | no | — | No backticks. |" },
  ]);
});

// A fixture repo: ci.yml with a job that needs another, review-gate.yml, and a doc that matches.
const WORKFLOWS = {
  "ci.yml": [
    "on: push",
    "jobs:",
    "  lint:",
    "    name: lint (${{ matrix.package }})",
    "    strategy:",
    "      matrix:",
    "        package: [a, b]",
    "  build:",
    "    needs: lint",
    "  ci:",
    "    name: CI",
    "    needs: [lint, build]",
    "",
  ].join("\n"),
  "review-gate.yml": ["on: pull_request_target", "jobs:", "  review-gate:", "    name: review-gate", ""].join("\n"),
};
const ROWS = [
  "| `lint (a)` | `ci.yml` | every run | no | — | Lints a. |",
  "| `lint (b)` | `ci.yml` | every run | no | — | Lints b. |",
  "| `build` | `ci.yml` | every run | no | `lint (a)`, `lint (b)` | Builds. |",
  "| `CI` | `ci.yml` | every run | yes | `lint (a)`, `lint (b)`, `build` | All of ci.yml. |",
  "| `review-gate` | `review-gate.yml` | every run | yes | — | The verdict. |",
];
const doc = (rows, extra = "") =>
  [
    "# CI",
    "## Checks",
    "Main requires only `CI` and `review-gate`.",
    "",
    "| Check | Workflow | When | Required | Needs | What it does |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
    extra,
    "## Next",
    "",
  ].join("\n");

function run(workflows, docText) {
  const dir = mkdtempSync(join(tmpdir(), "check-ci-doc-"));
  try {
    mkdirSync(join(dir, ".github/workflows"), { recursive: true });
    mkdirSync(join(dir, "docs"));
    for (const [f, text] of Object.entries(workflows)) writeFileSync(join(dir, ".github/workflows", f), text);
    writeFileSync(join(dir, "docs/ci.md"), docText);
    const r = spawnSync(CHECK, [dir], { encoding: "utf8" });
    return { status: r.status, out: r.stdout + r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a doc that matches its workflows passes", () => {
  const r = run(WORKFLOWS, doc(ROWS));
  assert.equal(r.status, 0, r.out);
});

test("a renamed job fails: the new name has no row and the old row names no job", () => {
  const renamed = { ...WORKFLOWS, "ci.yml": WORKFLOWS["ci.yml"].replace("  build:\n", "  build:\n    name: compile\n") };
  const r = run(renamed, doc(ROWS));
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /ci\.yml `compile`: no row/);
  assert.match(r.out, /ci\.yml `build`: the row names no job/);
});

test("a dropped `needs:` fails, naming the job and the need", () => {
  const dropped = { ...WORKFLOWS, "ci.yml": WORKFLOWS["ci.yml"].replace("needs: [lint, build]", "needs: [lint]") };
  const r = run(dropped, doc(ROWS));
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /ci\.yml `CI`: the workflow needs `lint \(a\)`, `lint \(b\)`; the row says `lint \(a\)`, `lint \(b\)`, `build`/);
});

test("a need the row leaves out fails too", () => {
  const rows = ROWS.map((r) => r.replace("| `lint (a)`, `lint (b)` | Builds.", "| `lint (a)` | Builds."));
  const r = run(WORKFLOWS, doc(rows));
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /ci\.yml `build`: the workflow needs `lint \(a\)`, `lint \(b\)`; the row says `lint \(a\)`/);
});

test("another job marked required fails, and so does a sentence that calls it required", () => {
  const marked = run(WORKFLOWS, doc(ROWS.map((r) => r.replace("| `build` | `ci.yml` | every run | no", "| `build` | `ci.yml` | every run | yes"))));
  assert.equal(marked.status, 1, marked.out);
  assert.match(marked.out, /required: the table marks .*`build`/);
  const said = run(WORKFLOWS, doc(ROWS, "A maintainer adds `build` to the required checks.\n"));
  assert.equal(said.status, 1, said.out);
  assert.match(said.out, /calls another job required/);
});

test("a row in another shape, a duplicate row or no table fails", () => {
  const bad = run(WORKFLOWS, doc([...ROWS, "| build | ci.yml | every run | no | — | No backticks. |"]));
  assert.equal(bad.status, 1, bad.out);
  assert.match(bad.out, /a row not in the table's shape/);
  const twice = run(WORKFLOWS, doc([...ROWS, ROWS[2]]));
  assert.equal(twice.status, 1, twice.out);
  assert.match(twice.out, /ci\.yml `build`: more than one row/);
  const none = run(WORKFLOWS, "# CI\n");
  assert.equal(none.status, 1, none.out);
  assert.match(none.out, /no Checks table/);
});

test("a repo without the doc or the workflows is a broken run (exit 2)", () => {
  const r = spawnSync(CHECK, [tmpdir()], { encoding: "utf8" });
  assert.equal(r.status, 2, r.stdout + r.stderr);
});

test("this repo's docs/ci.md matches its workflows", () => {
  const r = spawnSync(CHECK, [], { encoding: "utf8", cwd: ROOT });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /docs\/ci\.md matches/);
});
