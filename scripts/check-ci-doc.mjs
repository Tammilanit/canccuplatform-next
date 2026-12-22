// docs/ci.md's Checks table against .github/workflows/*.yml (#959, #1403): one row per job, no
// row for a job that is gone, each row's Needs the job's `needs:`, and only `CI` and
// `review-gate` required, the two checks the main ruleset requires. The doc went stale with
// almost every CI change; this makes the next drift fail. Text, not a YAML parser, as in
// .github/scripts/ci-umbrella.mjs: it runs on a bare node with no install.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const REQUIRED = [
  ["ci.yml", "CI"],
  ["review-gate.yml", "review-gate"],
];

// A workflow's jobs: id, check names and the ids it needs. The check name is the job's `name:`,
// else its id; a `${{ matrix.x }}` with an inline list (`x: [a, b]`) gives one name per value,
// a computed matrix `<x>`, as the doc writes it (`module (<name>)`).
export function jobs(text) {
  const body = text.split(/^jobs:\s*$/m)[1] ?? "";
  const parts = body.split(/^  ([\w-]+):\s*$/m).slice(1);
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const [id, block] = [parts[i], parts[i + 1]];
    const raw = block.match(/^    name: (.+?)\s*$/m)?.[1].replace(/^(["'])(.*)\1$/, "$2") ?? id;
    let names = [raw];
    for (const [expr, key] of raw.matchAll(/\$\{\{\s*matrix\.([\w-]+)\s*\}\}/g)) {
      const list = block.match(new RegExp(`^ +${key}: \\[(.*)\\]\\s*$`, "m"));
      const values = list ? list[1].split(",").map((v) => v.trim()) : [`<${key}>`];
      names = names.flatMap((n) => values.map((v) => n.replace(expr, v)));
    }
    out.push({ id, names, needs: needsOf(block) });
  }
  return out;
}

// `needs: a`, `needs: [a, b]` or a block list of `- a` lines, at the key's indent or deeper; a
// ` # comment` after any of them is YAML's, not a need.
const uncommented = (s) => s.replace(/(^|\s)#.*$/, "").trim();
function needsOf(block) {
  const line = block.match(/^    needs:(.*)$/m);
  if (!line) return [];
  const value = uncommented(line[1]);
  if (value.startsWith("[")) return value.slice(1, -1).split(",").map((v) => v.trim()).filter(Boolean);
  if (value) return [value];
  const after = block.slice(line.index + line[0].length).split("\n").slice(1);
  const list = [];
  for (const l of after) {
    const m = l.match(/^ {4,}- (.*)$/);
    if (!m) break;
    list.push(uncommented(m[1]));
  }
  return list;
}

// The rows of the doc's Checks table:
// `| \`check\` | \`workflow.yml\` | when | yes|no | \`need\`, … or — | what it does |`.
// A row in another shape comes back as `bad`, so a typo fails instead of hiding a job.
export function checkRows(doc) {
  const section = doc.split(/^## Checks\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const rows = [];
  for (const line of section.split("\n").filter((l) => l.startsWith("| ")).slice(1)) {
    const m = line.match(/^\| `([^`]+)` \| `([\w-]+\.yml)` \| [^|]*\S[^|]* \| (yes|no) \| (`[^`]+`(?:, `[^`]+`)*|—) \| \S/);
    if (!m) {
      rows.push({ bad: line.slice(0, 80) });
      continue;
    }
    const needs = m[4] === "—" ? [] : [...m[4].matchAll(/`([^`]+)`/g)].map((n) => n[1]);
    rows.push({ name: m[1], workflow: m[2], required: m[3] === "yes", needs });
  }
  return rows;
}

// `<name>` and `<module>` are the same placeholder: the doc may name it as it reads best.
const same = (name) => name.replace(/<[^>]*>/g, "<>");
const key = (workflow, name) => `${workflow} \`${name}\``;
const list = (names) => names.map((n) => `\`${n}\``).join(", ") || "—";
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Every disagreement between the doc and the workflows under ROOT, one line each.
export function problems(root) {
  const dir = join(root, ".github/workflows");
  const doc = readFileSync(join(root, "docs/ci.md"), "utf8");
  const found = [];
  const byKey = new Map();
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".yml")).sort()) {
    const all = jobs(readFileSync(join(dir, f), "utf8"));
    const namesOf = new Map(all.map((j) => [j.id, j.names]));
    for (const j of all) {
      const needs = j.needs.flatMap((id) => namesOf.get(id) ?? [`<unknown job ${id}>`]);
      for (const n of j.names) byKey.set(`${f} ${same(n)}`, { workflow: f, name: n, needs });
    }
  }

  const rows = checkRows(doc);
  if (!rows.length) return ['docs/ci.md: no Checks table (a "## Checks" section with a table)'];
  for (const r of rows.filter((r) => r.bad)) found.push(`docs/ci.md: a row not in the table's shape: ${r.bad}`);
  const good = rows.filter((r) => !r.bad);
  const seen = new Set();
  for (const r of good) {
    const k = `${r.workflow} ${same(r.name)}`;
    if (seen.has(k)) found.push(`${key(r.workflow, r.name)}: more than one row`);
    seen.add(k);
    const job = byKey.get(k);
    if (!job) {
      found.push(`${key(r.workflow, r.name)}: the row names no job`);
      continue;
    }
    const want = job.needs.map(same).sort().join("\n");
    if (r.needs.map(same).sort().join("\n") !== want) {
      found.push(`${key(r.workflow, r.name)}: the workflow needs ${list(job.needs)}; the row says ${list(r.needs)}`);
    }
  }
  for (const [k, job] of byKey) if (!seen.has(k)) found.push(`${key(job.workflow, job.name)}: no row in docs/ci.md`);

  const marked = good.filter((r) => r.required).map((r) => key(r.workflow, r.name)).sort();
  const required = REQUIRED.map(([w, n]) => key(w, n)).sort();
  if (marked.join("\n") !== required.join("\n")) {
    found.push(`required: the table marks ${marked.join(", ") || "none"}; main requires ${required.join(", ")}`);
  }
  if (!/main requires only `CI` and `review-gate`/i.test(doc)) found.push("docs/ci.md: no sentence \"Main requires only `CI` and `review-gate`\"");
  found.push(...requiredClaims(doc, good.filter((r) => !r.required).map((r) => r.name)));
  return found;
}

// A sentence that calls a job required when main does not require it: the drift #941 found.
function requiredClaims(doc, names) {
  if (!names.length) return [];
  const others = `\`(?:${names.map(escape).join("|")})\``;
  const claims = [
    new RegExp(`adds ${others} to the required checks`),
    new RegExp(`${others} (?:job )?is (?:in )?(?:the |a )?required`),
    new RegExp(`required (?:checks? |job )?${others}`),
    new RegExp(`required checks?\\W* (?:is|are) ${others}`),
  ];
  const rowOf = new RegExp(`^\\| (?:${others}) `);
  return doc
    .split("\n")
    .map((l, i) => [i + 1, l])
    .filter(([, l]) => claims.some((re) => re.test(l)) || (rowOf.test(l) && /required/i.test(l.replace(/not a required check/gi, ""))))
    .map(([n, l]) => `docs/ci.md:${n}: calls another job required: ${l.slice(0, 100)}`);
}

export function main(argv) {
  const root = argv[0] ?? process.cwd();
  if (!existsSync(join(root, "docs/ci.md")) || !existsSync(join(root, ".github/workflows"))) {
    console.error(`check-ci-doc: ${root} has no docs/ci.md or .github/workflows/`);
    return 2;
  }
  const found = problems(root);
  for (const p of found) console.log(`FAIL ${p}`);
  if (found.length) {
    console.log("check-ci-doc: docs/ci.md's Checks table and .github/workflows/ disagree; fix the doc (or the workflow).");
    return 1;
  }
  console.log("check-ci-doc: docs/ci.md matches .github/workflows/");
  return 0;
}

// Through a symlinked checkout too: import.meta.url is the real path, argv[1] the link's.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) process.exit(main(process.argv.slice(2)));
