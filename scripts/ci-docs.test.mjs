// docs/ci.md against the workflows (#959): its Checks table has one row per job of
// .github/workflows/*.yml and no row for a job that is gone, and it calls only `CI` and
// `review-gate` required, the two checks the main ruleset requires. The doc went stale with each
// CI change; this keeps the next change honest. Text, not a YAML parser, as in
// .github/scripts/ci-umbrella.mjs: it runs on a bare node with no install.
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const ROOT = new URL("..", import.meta.url);
const WORKFLOWS = new URL(".github/workflows/", ROOT);
const DOC = readFileSync(new URL("docs/ci.md", ROOT), "utf8");
const REQUIRED = ["ci.yml CI", "review-gate.yml review-gate"];

// The check names of a workflow's jobs: each job's `name:`, else its id. A `${{ matrix.x }}`
// with an inline list (`x: [a, b]`) gives one name per value; a computed matrix gives `<x>`,
// as the doc writes it (`module (<name>)`).
function jobNames(text) {
  const body = text.split(/^jobs:\s*$/m)[1] ?? "";
  const parts = body.split(/^  ([\w-]+):\s*$/m).slice(1);
  const names = [];
  for (let i = 0; i < parts.length; i += 2) {
    const [id, block] = [parts[i], parts[i + 1]];
    const raw = block.match(/^    name: (.+?)\s*$/m)?.[1].replace(/^(["'])(.*)\1$/, "$2") ?? id;
    let expanded = [raw];
    for (const [expr, key] of raw.matchAll(/\$\{\{\s*matrix\.([\w-]+)\s*\}\}/g)) {
      const list = block.match(new RegExp(`^ +${key}: \\[(.*)\\]\\s*$`, "m"));
      const values = list ? list[1].split(",").map((v) => v.trim()) : [`<${key}>`];
      expanded = expanded.flatMap((n) => values.map((v) => n.replace(expr, v)));
    }
    names.push(...expanded);
  }
  return names;
}

// The rows of the doc's Checks table: `| \`check\` | \`workflow file\` | yes|no | what it does |`.
// A row in another shape is returned as `bad`, so a typo fails instead of hiding a job.
function checkRows(doc) {
  const section = doc.split(/^## Checks\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const rows = [];
  for (const line of section.split("\n").filter((l) => l.startsWith("| ")).slice(1)) {
    const m = line.match(/^\| `([^`]+)` \| `([\w-]+\.yml)` \| (yes|no) \| \S/);
    rows.push(m ? { name: m[1], workflow: m[2], required: m[3] === "yes" } : { bad: line.slice(0, 80) });
  }
  return rows;
}

// `<name>` and `<module>` are the same placeholder: the doc may name it as it reads best.
const key = (workflow, name) => `${workflow} ${name.replace(/<[^>]*>/g, "<>")}`;

function workflowKeys() {
  return readdirSync(WORKFLOWS)
    .filter((f) => f.endsWith(".yml"))
    .flatMap((f) => jobNames(readFileSync(new URL(f, WORKFLOWS), "utf8")).map((n) => key(f, n)));
}

const rows = checkRows(DOC);
const rowKeys = rows.filter((r) => !r.bad).map((r) => key(r.workflow, r.name));
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("the job names: name or id, inline matrix lists expanded, computed ones a placeholder", () => {
  const text = [
    "on: push",
    "jobs:",
    "  plain:",
    "    runs-on: ubuntu-latest",
    "  named:",
    "    name: 'a check'",
    "    steps:",
    "      - name: not a job name",
    "  listed:",
    "    name: lint (${{ matrix.package }})",
    "    strategy:",
    "      matrix:",
    "        package: [kit-ts, kit-py]",
    "  computed:",
    "    name: module (${{ matrix.module }})",
    "    strategy:",
    "      matrix:",
    "        module: ${{ fromJSON(needs.list.outputs.modules) }}",
    "",
  ].join("\n");
  assert.deepEqual(jobNames(text), ["plain", "a check", "lint (kit-ts)", "lint (kit-py)", "module (<module>)"]);
});

test("the table rows: check, workflow file and required; another shape is reported", () => {
  const doc = [
    "## Checks",
    "| Check | Workflow | Required | What it does |",
    "|---|---|---|---|",
    "| `CI` | `ci.yml` | yes | All of ci.yml. |",
    "| `module (<name>)` | `ci.yml` | no | One module. |",
    "| naming | ci.yml | no | No backticks. |",
    "",
    "## Next",
    "| `other` | `x.yml` | no | Another table. |",
  ].join("\n");
  assert.deepEqual(checkRows(doc), [
    { name: "CI", workflow: "ci.yml", required: true },
    { name: "module (<name>)", workflow: "ci.yml", required: false },
    { bad: "| naming | ci.yml | no | No backticks. |" },
  ]);
});

test("every Checks row of docs/ci.md is a `check` | `workflow.yml` | yes|no row", () => {
  assert.ok(rows.length >= 20, `found only ${rows.length} rows: is the table under "## Checks"?`);
  assert.deepEqual(rows.filter((r) => r.bad), []);
});

test("every job of .github/workflows/*.yml has a row in docs/ci.md's Checks table", () => {
  const jobs = workflowKeys();
  assert.ok(jobs.includes("ci.yml lint-types-test (kit-py)"), `the parser missed ci.yml's matrix: ${jobs}`);
  assert.deepEqual(jobs.filter((k) => !rowKeys.includes(k)), []);
});

test("every row of docs/ci.md's Checks table names a job that exists, once", () => {
  const jobs = workflowKeys();
  assert.deepEqual(rowKeys.filter((k) => !jobs.includes(k)), []);
  assert.deepEqual(rowKeys.filter((k, i) => rowKeys.indexOf(k) !== i), []);
});

test("the Checks table marks only CI and review-gate required, as the main ruleset does", () => {
  const marked = rows.filter((r) => r.required).map((r) => key(r.workflow, r.name));
  assert.deepEqual(marked.sort(), [...REQUIRED].sort());
  assert.match(DOC, /main requires only `CI` and `review-gate`/);
});

test("no line of docs/ci.md calls another job a required check", () => {
  const names = rows.filter((r) => !r.bad && !r.required).map((r) => escape(r.name));
  const others = `\`(?:${names.join("|")})\``;
  const claims = [
    new RegExp(`adds ${others} to the required checks`),
    new RegExp(`${others} (?:job )?is (?:in )?(?:the |a )?required`),
    new RegExp(`required (?:checks? |job )?${others}`),
    new RegExp(`required checks?\\W* (?:is|are) ${others}`),
  ];
  const lines = DOC.split("\n").map((l, i) => [i + 1, l]);
  const hits = lines.filter(([, l]) => claims.some((re) => re.test(l))).map(([n, l]) => `${n}: ${l.slice(0, 100)}`);
  assert.deepEqual(hits, []);
  // A row of a check main does not require says nothing about required checks but that.
  const rowClaims = DOC.split("\n")
    .filter((l) => names.some((n) => new RegExp(`^\\| \`${n}\` `).test(l)))
    .filter((l) => /required/i.test(l.replace(/not a required check/gi, "")));
  assert.deepEqual(rowClaims.map((l) => l.slice(0, 100)), []);
});
