// Which module legs a run of ci.yml takes (#1531, docs/ci.md#ci-tiers): a pull request and its
// queue entry run screen's legs (its own and its browser legs, about a fifth of their CI time)
// only when a changed path is one their tests read, or one the map does not know; every other leg
// always. A push to main that runs at all (no passed queue run of its commit) and the nightly run
// take every leg. Both of a PR's events diff the same base, so the queue keeps the PR's scope and
// same-tree.mjs stays right (#1245).
// Usage: node ci-scope.mjs --event EVENT [--base REV] --modules JSON [--summary FILE]
//   prints `modules=<JSON>` for $GITHUB_OUTPUT; with --summary, what was left to the nightly run.
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

const PATH_EVENTS = new Set(["pull_request", "merge_group"]);
const FULL_EVENTS = new Set(["push", "schedule"]);
const SCREEN_LEG = /^screen(:browser-\d+)?$/;

// What screen's tests read, settled from their imports and file reads: the module, the local
// packages it links (package.json), the demo themes, fonts, media and feed, the Moments scenes,
// the Postgres and Valkey its legs start from Compose, and the check itself (the workflow, its
// action, the runner). First match wins; a `*` also matches `/`. A path no line matches runs them.
const MAP = [
  ["modules/screen/*", true],
  ["modules/theming/fonts/*", true],
  ["packages/kit-ts/*", true],
  ["packages/ui/*", true],
  ["events/demo/*", true],
  ["contracts/moments/*", true],
  ["deploy/compose.yml", true],
  ["deploy/compose.test.yml", true],
  [".github/*", true],
  ["scripts/check-module", true],
  ["modules/*", false],
  ["packages/*", false],
  ["contracts/*", false],
  ["deploy/*", false],
  ["docs/*", false],
  ["setup/*", false],
  ["scripts/*", false],
  ["*.md", false],
];
const glob = (pattern) =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
const RULES = MAP.map(([pattern, reads]) => [glob(pattern), reads]);

/** true when screen's tests read the path, false when they do not, null when the map does not know it. */
export const readsScreen = (path) => RULES.find(([re]) => re.test(path))?.[1] ?? null;

/** `{ modules, left, why }`: the legs to run, the legs left to the nightly run, a line per decision. */
export function scope({ event, paths, modules }) {
  if (FULL_EVENTS.has(event)) return { modules, left: [], why: [`${event}: every leg`] };
  if (!PATH_EVENTS.has(event)) throw new Error(`unknown event ${event}`);
  const why = paths.flatMap((path) => {
    const reads = readsScreen(path);
    if (reads === false) return [];
    return [`${path}: ${reads ? "read by screen's tests" : "unknown to the map, so screen's legs run"}`];
  });
  if (why.length) return { modules, left: [], why };
  return {
    modules: modules.filter((m) => !SCREEN_LEG.test(m)),
    left: modules.filter((m) => SCREEN_LEG.test(m)),
    why: ["no changed path is read by screen's tests"],
  };
}

/** The run's summary: what was left to the nightly run, and why. */
export const summary = (event, { left, why }) =>
  [
    `### CI: module legs (${event})`,
    "",
    left.length
      ? `Left to the nightly run: ${left.map((m) => `\`${m}\``).join(", ")}.`
      : "Nothing is left to the nightly run: every module leg runs.",
    "",
    "Why:",
    ...why.map((line) => `- ${line}`),
    "",
  ].join("\n");

// --no-renames: a moved file counts under both paths, so a move out of screen still runs its legs.
const changedPaths = (base) =>
  execFileSync("git", ["diff", "--name-only", "--no-renames", base, "HEAD"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values: opts } = parseArgs({
    options: {
      event: { type: "string" },
      base: { type: "string" },
      modules: { type: "string" },
      summary: { type: "string" },
    },
  });
  if (!opts.event || !opts.modules || (PATH_EVENTS.has(opts.event) && !opts.base)) {
    console.error("usage: ci-scope.mjs --event EVENT [--base REV] --modules JSON [--summary FILE]");
    process.exit(2);
  }
  const paths = PATH_EVENTS.has(opts.event) ? changedPaths(opts.base) : [];
  const out = scope({ event: opts.event, paths, modules: JSON.parse(opts.modules) });
  if (opts.summary) appendFileSync(opts.summary, summary(opts.event, out));
  console.error(`ci-scope: ${opts.event}, ${paths.length} changed paths, ${out.left.length} legs left to the nightly run`);
  console.log(`modules=${JSON.stringify(out.modules)}`);
}
