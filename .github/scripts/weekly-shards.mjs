#!/usr/bin/env node
// The weekly run's `screens` jobs (docs/ci.md#weekly, #1550): one per demo-stack shard and side,
// each on a stack of its own. On one stack the screenshot book outgrew its 90 minutes (1873 shots
// and checks, about 3.5 s each); the demo stack's shards each take 25 minutes or less, and
// together take the same shots. Each side's shards come from scripts/demo-stack-plan.mjs, the
// base's with `--known-at` its step tag, so it takes only the groups the tag's scripts know.
// Usage: weekly-shards.mjs --event EVENT --head FILE --base FILE
//          FILE is a planner's output (its `shards=` line); prints for $GITHUB_OUTPUT
//          `screens=true|false` (false when no job: a matrix may not be empty) and `shards=`,
//          a JSON list of { side, shard, groups, select }.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

// The guard and the fit sweep take no PNG, so screen-diff has nothing of the tag's to compare.
const NO_SHOT = ["guard", "fit"];

/**
 * The jobs of both sides. On a pull request the base takes its shard's groups whole, as its shots
 * did on one stack (#838): the tag's scripts may not know this commit's shot names, so of the
 * choice only the cut into parts stays, which keeps a screens half a half.
 */
export function shardsOf({ event, head, base }) {
  const baseSelect = (select) => (event === "pull_request" ? (/--part \S+/.exec(select)?.[0] ?? "") : select);
  const baseShards = base.flatMap((s) => {
    const groups = s.groups.split(",").filter((g) => g && !NO_SHOT.includes(g)).join(",");
    return groups ? [{ side: "base", ...s, groups, select: baseSelect(s.select) }] : [];
  });
  return [...head.map((s) => ({ side: "head", ...s })), ...baseShards];
}

const shardsIn = (file) => {
  const line = readFileSync(file, "utf8").match(/^shards=(.*)$/m);
  if (!line) throw new Error(`${file}: no shards= line`);
  return JSON.parse(line[1]);
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: o } = parseArgs({
    options: { event: { type: "string" }, head: { type: "string" }, base: { type: "string" } },
  });
  if (!o.event || !o.head || !o.base) {
    console.error("usage: weekly-shards.mjs --event EVENT --head FILE --base FILE");
    process.exit(2);
  }
  const shards = shardsOf({ event: o.event, head: shardsIn(o.head), base: shardsIn(o.base) });
  console.log(`screens=${shards.length > 0}`);
  console.log(`shards=${JSON.stringify(shards)}`);
}
