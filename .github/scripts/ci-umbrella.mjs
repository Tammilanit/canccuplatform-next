// The `CI` check of ci.yml (docs/ci.md, Checks): one check that stands for the whole workflow, so
// the ruleset and the dispatcher's repo contract can require one name. The job runs with
// always(), since a skipped required check counts as passed, and hands this script its `needs`
// (`toJSON(needs)` in NEEDS). Exit 0 when every job passed or was skipped on purpose, else 1.
import { pathToFileURL } from "node:url";

// The module matrix is skipped on purpose when no module has checks (the same rule as the
// `modules` job's), and every job on a merge-queue entry that `same-tree` found to be the tree its
// pull request's passing run checked (#1245); same-tree itself must pass.
const SKIPPED_ON_PURPOSE = {
  module: (needs) => needs["module-list"]?.outputs?.modules === "[]",
};
const sameTree = (needs) =>
  needs["same-tree"]?.result === "success" && needs["same-tree"]?.outputs?.same === "true";

export function failures(needs) {
  const jobs = Object.entries(needs ?? {});
  if (jobs.length === 0) return ["no job ran before CI: its needs list is empty"];
  return jobs
    .filter(([id, { result }]) => {
      if (result === "success") return false;
      return !(result === "skipped" && (sameTree(needs) || SKIPPED_ON_PURPOSE[id]?.(needs)));
    })
    .map(([id, { result }]) => `${id}: ${result}`);
}

// Job ids of a workflow file: the keys two spaces deep under `jobs:`. Text, not a YAML parser,
// so the self-test runs on a bare runner's node with no install; ci.yml keeps that shape.
export function jobIds(text) {
  const body = text.split(/^jobs:\s*$/m)[1] ?? "";
  return [...body.matchAll(/^  ([\w-]+):\s*$/gm)].map((m) => m[1]);
}

// A job's `needs:`, written as a block list (`- id` lines) or a flow list (`[a, b]`).
export function needsOf(text, id) {
  const body = text.split(/^jobs:\s*$/m)[1] ?? "";
  const block = body.split(new RegExp(`^  ${id}:\\s*$`, "m"))[1]?.split(/^  [\w-]+:\s*$/m)[0] ?? "";
  const flow = block.match(/^    needs: \[(.*)\]\s*$/m);
  if (flow) return flow[1].split(",").map((s) => s.trim()).filter(Boolean);
  const list = block.match(/^    needs:\s*\n((?:      - .*\n)+)/m);
  if (list) return [...list[1].matchAll(/^      - ([\w-]+)/gm)].map((m) => m[1]);
  const one = block.match(/^    needs: ([\w-]+)\s*$/m);
  return one ? [one[1]] : [];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const needs = JSON.parse(process.env.NEEDS ?? "{}");
  for (const [id, { result }] of Object.entries(needs)) console.log(`${id}: ${result}`);
  const failed = failures(needs);
  for (const f of failed) console.log(`::error title=CI::${f}`);
  process.exit(failed.length ? 1 : 0);
}
