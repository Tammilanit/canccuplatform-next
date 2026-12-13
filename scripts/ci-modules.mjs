#!/usr/bin/env node
// Which module legs CI's `module (<name>)` matrix runs (#1093, docs/ci.md#ci-tiers): a pull
// request only those its changed paths affect; the merge queue, a push to main and the nightly
// run every one, so nothing reaches main unchecked and a cross-module break shows at the queue at
// the latest (the trade of #835).
// Usage: node ci-modules.mjs --event EVENT --legs JSON [--base REV] [--summary FILE]
//          prints `modules=<JSON array>` for $GITHUB_OUTPUT; --legs is `scripts/check-module
//          --list`; with --summary, each changed path and what it runs, as Markdown.
// Tests: node --test scripts/ci-modules.test.mjs
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const PATH_EVENTS = new Set(["pull_request"]);
const FULL_EVENTS = new Set(["merge_group", "push", "schedule", "workflow_dispatch"]);

// What a changed path runs, first match wins (a `*` also matches `/`), in the style of
// scripts/demo-screenshots-groups.mjs: `all`, `none`, `own` (the module the path is in), or a
// function of the path that names the modules depending on it. A path no line matches runs every
// module, so a new kind of file is never skipped by mistake.
const MAP = [
  ["modules/*", "own"],
  // A package and the modules that name it (`file:../../packages/<name>` in their manifests, or
  // a file they read), through the packages that name it.
  ["packages/*", (path, deps) => deps(`packages/${path.split("/")[1]}`)],
  // A contract and the modules whose files name it: its tests read it by name (`events.md`,
  // `contract("games.md")`), through the contracts that name it (an OpenAPI `$ref`).
  ["contracts/*", (path, deps) => deps(path.split("/").pop())],
  ["events/demo/*", (_, deps) => deps("events/demo")],
  ["*.md", "none"],
  ["docs/*", "none"],
  // The checks themselves and the stack every module's image runs in.
  ["deploy/*", "all"],
  ["scripts/*", "all"],
  [".github/*", "all"],
];

// Modules whose tests read paths outside their own folder that the MAP line above misses: by
// walking the repo, or by a path the mention search does not follow (a relative path, or a path
// in a file under `docs/`, which MAP runs nothing for). Admin's role test holds its role list to
// every right the modules' and packages' src and the contracts name
// (modules/admin/tests/test_role_rights.py); screen's browser tests load theming's font files
// to pin text widths (modules/screen/test/player-browser.ts); admin's help page serves the
// event-bucket doc (modules/admin/src/canccu_admin/help_page.py).
const READERS = [
  ["modules/*/src/*", "admin"],
  ["packages/*/src/*", "admin"],
  ["contracts/*", "admin"],
  ["modules/theming/fonts/*", "screen"],
  ["docs/operations/event-bucket.md", "admin"],
];

const glob = (pattern) =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
const RULES = MAP.map(([pattern, runs]) => [glob(pattern), runs]);
const READ_BY = READERS.map(([pattern, module]) => [glob(pattern), module]);

/** The module a leg of check-module --list runs: `screen:browser-1` is screen's. */
const moduleOfLeg = (leg) => leg.split(":")[0];

/**
 * The modules a key names, through the packages that name a package and the machine-read
 * contracts (YAML, JSON: a `$ref`) that name a contract. Prose is never followed: the contracts'
 * Markdown links every contract to the others, and one README.md key would reach every module.
 * `mentions` lists the repo's files whose text holds a key (gitMentions).
 */
function dependents(key, mentions) {
  const found = new Set();
  const seen = new Set();
  const walk = (k) => {
    if (seen.has(k)) return;
    seen.add(k);
    const ofPackage = k.startsWith("packages/");
    for (const file of mentions(k)) {
      const [top, name] = file.split("/");
      if (top === "modules") found.add(name);
      else if (top === "packages" && ofPackage) walk(`packages/${name}`);
      else if (top === "contracts" && !ofPackage && /\.(ya?ml|json)$/.test(file))
        walk(file.split("/").pop());
    }
  };
  walk(key);
  return found;
}

/** `all`, or the set of modules one changed path runs. */
function runsOf(path, mentions) {
  const runs = RULES.find(([re]) => re.test(path))?.[1] ?? "all";
  if (runs === "all") return "all";
  const found =
    runs === "none"
      ? new Set()
      : runs === "own"
        ? new Set([path.split("/")[1]])
        : runs(path, (key) => dependents(key, mentions));
  for (const [re, module] of READ_BY) if (re.test(path)) found.add(module);
  return found;
}

/**
 * The legs an event and its changed paths run, in check-module's order, and for each path what it
 * runs (`why`). `legs` is check-module --list; a module named that has no checks runs nothing.
 */
export function affected({ event, paths, legs, mentions }) {
  if (FULL_EVENTS.has(event)) return { legs, why: [`${event}: every module`] };
  if (!PATH_EVENTS.has(event)) throw new Error(`unknown event ${event}`);
  const wanted = new Set();
  let all = false;
  const why = paths.map((path) => {
    const runs = runsOf(path, mentions);
    if (runs === "all") {
      all = true;
      return [path, "every module"];
    }
    for (const m of runs) wanted.add(m);
    const named = legs.filter((leg) => runs.has(moduleOfLeg(leg)));
    return [path, named.length ? [...new Set(named.map(moduleOfLeg))].join(", ") : "none"];
  });
  return {
    legs: all ? legs : legs.filter((leg) => wanted.has(moduleOfLeg(leg))),
    why: why.map(([path, what]) => `\`${path}\`: ${what}`),
  };
}

/** What runs and why, for the run's summary. */
export const summary = (event, out, legs) =>
  [
    `### CI: ${out.legs.length} of ${legs.length} module legs (${event})`,
    "",
    out.legs.length ? out.legs.map((leg) => `\`${leg}\``).join(", ") : "No module leg.",
    "",
    "Why:",
    ...out.why.map((line) => `- ${line}`),
    "",
  ].join("\n");

// A pull request's checkout is its merge commit; its first parent is the base it merges into.
// --no-renames: a file moved out of one module into another lists only its new path, so both
// paths must be mapped (as in demo-stack-plan.mjs).
const changedPaths = (base) =>
  execFileSync("git", ["diff", "--name-only", "--no-renames", base, "HEAD"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);

/** The tracked files under modules/, packages/ and contracts/ whose text holds a key. */
export const gitMentions = (cwd) => (key) => {
  try {
    return execFileSync(
      "git",
      ["grep", "-l", "-F", "-e", key, "--", "modules", "packages", "contracts"],
      { cwd, encoding: "utf8" },
    )
      .split("\n")
      .filter(Boolean)
      .sort();
  } catch (err) {
    // git grep exits 1 when nothing matches; anything else is a real failure.
    if (err.status === 1) return [];
    throw err;
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values: opts } = parseArgs({
    options: {
      event: { type: "string" },
      base: { type: "string" },
      legs: { type: "string" },
      summary: { type: "string" },
    },
  });
  if (!opts.event || !opts.legs || (PATH_EVENTS.has(opts.event) && !opts.base)) {
    console.error("usage: ci-modules.mjs --event EVENT --legs JSON [--base REV] [--summary FILE]");
    process.exit(2);
  }
  const legs = JSON.parse(opts.legs);
  const paths = PATH_EVENTS.has(opts.event) ? changedPaths(opts.base) : [];
  const out = affected({ event: opts.event, paths, legs, mentions: gitMentions() });
  if (opts.summary) appendFileSync(opts.summary, summary(opts.event, out, legs));
  console.error(`ci-modules: ${opts.event}, ${paths.length} changed paths, ${out.legs.length} legs`);
  console.log(`modules=${JSON.stringify(out.legs)}`);
}
