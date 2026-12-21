// Every workflow step runs bash with pipefail (#1358, docs/ci.md, ci-scripts). A step with no
// `shell:` runs GitHub's `bash -e {0}`, which has no pipefail, so `cmd | tee -a "$GITHUB_OUTPUT"`
// passes when cmd fails; `shell: bash` runs `bash --noprofile --norc -eo pipefail {0}`. So each
// workflow sets `defaults: run: shell: bash` at its top, and no job, step or composite action
// step picks a shell without pipefail. Exit 0 when all do, else 1 with one ::error line each.
// Text, not a YAML parser, as in ci-umbrella.mjs: it runs on a bare runner's node with no install.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const COMMENT = /\s+#.*$/;

// `bash`, or a custom bash command line that sets pipefail (`-o pipefail`, `-eo pipefail`, …).
export function hasPipefail(shell) {
  const value = shell.replace(COMMENT, "").trim();
  return value === "bash" || /^bash\s(.*\s)?-[a-z]*o\s+pipefail(\s|$)/.test(value);
}

// The top-level `defaults:` block (column 0) must hold `run:` with `shell: bash` under it; a
// job's own defaults do not count, since a new job would not inherit them.
function hasDefault(text) {
  const block = text.match(/^defaults:[ \t]*\n((?:[ \t]+.*\n|[ \t]*\n)*)/m)?.[1] ?? "";
  const run = block.match(/^  run:[ \t]*\n((?:    .*\n|[ \t]*\n)*)/m)?.[1] ?? "";
  return /^    shell:[ \t]*bash[ \t]*(#.*)?$/m.test(run);
}

// kind "workflow" (.github/workflows/*.yml) needs the default; kind "action" (a composite
// action, which cannot set one and names a shell on each step) gets only the shell check.
export function problems(text, kind) {
  const found = [];
  if (kind === "workflow" && !hasDefault(text)) {
    found.push("no top-level `defaults: run: shell: bash`: steps without a shell run `bash -e`, with no pipefail");
  }
  text.split("\n").forEach((line, i) => {
    const shell = line.match(/^\s+(?:- )?shell:\s*(.*)$/)?.[1];
    if (shell !== undefined && !hasPipefail(shell)) {
      found.push(`line ${i + 1}: shell: ${shell.trim()} has no pipefail; use \`bash\``);
    }
  });
  return found;
}

export function repoFiles(root = ROOT) {
  const list = (dir) => readdirSync(`${root}/${dir}`, { withFileTypes: true });
  const workflows = list(".github/workflows")
    .filter((e) => e.isFile() && /\.ya?ml$/.test(e.name))
    .map((e) => ({ path: `${root}/.github/workflows/${e.name}`, kind: "workflow" }));
  const actions = list(".github/actions")
    .filter((e) => e.isDirectory())
    .flatMap((e) => ["action.yml", "action.yaml"].map((f) => `${root}/.github/actions/${e.name}/${f}`))
    .filter((path) => existsSync(path))
    .map((path) => ({ path, kind: "action" }));
  return [...workflows, ...actions];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let failed = false;
  for (const { path, kind } of repoFiles()) {
    const file = path.slice(ROOT.length + 1);
    for (const p of problems(readFileSync(path, "utf8"), kind)) {
      console.log(`::error file=${file}::${p}`);
      failed = true;
    }
  }
  if (!failed) console.log("every workflow step runs bash with pipefail");
  process.exit(failed ? 1 : 0);
}
