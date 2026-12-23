#!/usr/bin/env node
// The demo stack's first job (#461, docs/ci.md#tiers): which tier a run needs, from the event and
// the changed paths, and so which of the API tests, the soak and the screenshot shards run, and
// which screen shots (#835).
// Usage: node demo-stack-plan.mjs --event EVENT [--base REV] [--book] [--same-tree]
//          [--known-at REV] [--summary FILE]
//          KEY=value lines for $GITHUB_OUTPUT; with --summary, what runs and why as Markdown;
//          with --known-at, only the groups the scripts at REV know (the weekly run's step tag)
//        node demo-stack-plan.mjs --self-test
// The changed paths are `git diff --name-only --no-renames REV HEAD`, read for a pull request, a
// merge queue entry and a push to main: each runs what its changes affect, but a push to main
// takes no screenshot (#861). The nightly run and a manual run are the full run; a manual run with
// --book is the screenshot book.
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import {
  GROUPS,
  SHARDS,
  apiOf,
  asModule,
  moduleOf,
  needsOf,
} from "./demo-screenshots-groups.mjs";
import { screensFor } from "./demo-stack-shots.mjs";
import { THEMES } from "../modules/screen/test/stack/screen-views.mjs";

const PATH_EVENTS = new Set(["pull_request", "merge_group", "push"]);
const FULL_EVENTS = new Set(["schedule", "workflow_dispatch"]);
// The screens in this many shards when they take every view (the full run, or a change every view
// draws on: about 20 minutes in one), cut by screen-views.mjs `chosen` (`--part`), and the layout
// guard always, by theme (`guardThemes`, #1093), so no shard runs past about 12 minutes.
const PARTS = 2;
// The guard and the fit sweep on a pull request and its queue entry (#1531): the default theme,
// Synthwave (the busiest frames) and the themes the change touches; all eight when it touches the
// guard, the fit sweep or theming (its schema included), and nightly. More than this many themes
// cut the guard in two, each half then holding at least one.
const GUARD_ALWAYS = ["default", "synthwave"];
const GUARD_ALL = [
  /^modules\/theming\//,
  /^packages\/ui\/src\/layout-guard/,
  /^modules\/screen\/test\/stack\/(guard|fit-sweep|quarantine)/,
];
const GUARD_ONE_SHARD = 4;

/** The themes the guard and the fit sweep check for the changed paths: null for all eight. */
export function guardThemesFor(paths) {
  if (paths.some((p) => GUARD_ALL.some((re) => re.test(asModule(p))))) return null;
  const touched = paths.map((p) => /^events\/demo\/themes\/([^/]+)\//.exec(p)?.[1]);
  return THEMES.filter((t) => GUARD_ALWAYS.includes(t) || touched.includes(t));
}

/** The options scripts/demo-screenshots takes for a choice of screen shots. */
const flags = ({ themes, strips, book, shots }) =>
  [
    themes && `--themes ${themes.join(",")}`,
    strips && "--strips",
    book && "--book",
    shots?.length && `--shots ${shots.join(",")}`,
  ]
    .filter(Boolean)
    .join(" ");

const shardsFor = (wanted, select, guarded = null) =>
  SHARDS.flatMap(({ shard, groups }) => {
    const own = groups.filter((g) => wanted.has(g)).join(",");
    if (!own) return [];
    // The guard and the fit sweep never take the screens' themes (#1007), only their own (#1531).
    const guard = shard === "guard" || shard === "fit";
    const themes = guarded ? ` --themes ${guarded.join(",")}` : "";
    const base = guard ? `${select.replace(/--themes \S+/, "")}${themes}`.replace(/\s+/g, " ").trim() : select; // prettier-ignore
    const cut =
      (shard === "guard" && (guarded?.length ?? THEMES.length) > GUARD_ONE_SHARD) ||
      (shard === "screens" && !/--shots /.test(select));
    if (!cut) return [{ shard, groups: own, select: base }];
    return Array.from({ length: PARTS }, (_, i) => ({
      shard: `${shard}-${i + 1}`,
      groups: own,
      select: `${base} --part ${i + 1}/${PARTS}`.trim(),
    }));
  });

const inOrder = (wanted) => GROUPS.filter((g) => wanted.has(g)).join(",");

/**
 * The run an event and its changed paths need. `api` is the module list scripts/demo-stack-test
 * takes (`all`, or the modules whose tests cover the changed ones: its platform smoke runs
 * whatever the list). The soak guards the player's memory over a day, so it runs for screen and
 * on a full tier. `check`: the merge queue writes no PNG of a page and no artifact. A push to
 * main takes no shot at all: the merge queue has just checked the same tree, and nothing reads
 * the push run's PNGs (#861); its API tests still write the image cache. `select` is
 * the screen shots' choice every shard hands scripts/demo-screenshots, `groups` every group of
 * the run (the weekly run's one stack), `why` a line for each decision.
 */
export function plan({ event, paths, book = false, sameTree = false }) {
  if (!PATH_EVENTS.has(event) && !FULL_EVENTS.has(event))
    throw new Error(`unknown event ${event}`);
  if (book && event !== "workflow_dispatch")
    throw new Error("the screenshot book is a manual run's");
  if (sameTree && event !== "merge_group")
    throw new Error("only a merge queue entry can be the same tree as its PR's run");
  const check = event === "merge_group";
  // .github/scripts/same-tree.mjs found the entry to be the tree its PR's passing run checked,
  // against the same base, so with the same plan (#1245).
  if (sameTree)
    return {
      tier: "same-tree",
      api: "",
      soak: false,
      check,
      run: "same-tree",
      groups: "",
      select: "",
      shards: [],
      why: ["merge queue: the same tree as its pull request's passing run, which checked it"],
    };
  if (FULL_EVENTS.has(event)) {
    const select = flags({ strips: true, book });
    return {
      tier: "full",
      api: "all",
      soak: true,
      check,
      run: book ? "book" : "full",
      groups: GROUPS.join(","),
      select,
      shards: shardsFor(new Set(GROUPS), select),
      why: [
        book
          ? `${event}, the book: every view in every theme, the strips, portrait and one 4K shot per layout`
          : `${event}: every view in every theme at 1920×1080, and the strips`,
      ],
    };
  }
  const needs = paths.map(needsOf);
  const code = paths.filter((_, i) => needs[i] !== "docs");
  if (code.length === 0)
    return {
      tier: "docs",
      api: "",
      soak: false,
      check,
      run: "affected",
      groups: "",
      select: "",
      shards: [],
      why: ["only docs changed"],
    };
  const full = needs.includes("full");
  const modules = [...new Set(code.map(moduleOf))].sort();
  const tier = {
    tier: full ? "full" : "module",
    api: full ? "all" : [...new Set(modules.map(apiOf))].sort().join(","),
    soak: full || modules.includes("screen"),
    check,
    run: "affected",
  };
  if (event === "push")
    return {
      ...tier,
      groups: "",
      select: "",
      shards: [],
      why: ["push to main: no screenshot, the merge queue checked the same tree"],
    };
  const wanted = new Set(full ? GROUPS : needs.filter(Array.isArray).flat());
  const screens = screensFor(paths);
  const why = code.map((path) => {
    const n = needsOf(path);
    const what = n === "full" ? "every group" : n.length ? n.join(", ") : "no shots";
    return `${path}: ${what}`;
  });
  if (screens) why.push(...screens.why.map((line) => `screens: ${line}`));
  if (screens?.shots?.length === 0) {
    wanted.delete("screens");
    why.push("screens: the views named are drawn only in portrait or at 4K, which the book takes");
  }
  const select = screens ? flags({ ...screens, book: false }) : "";
  const guarded = guardThemesFor(code);
  if (wanted.has("guard") || wanted.has("fit"))
    why.push(
      guarded
        ? `guard and fit sweep: the default theme, Synthwave and the themes changed; the rest nightly`
        : "guard and fit sweep: every theme, as the guard, the fit sweep or theming changed",
    );
  return {
    ...tier,
    groups: inOrder(wanted),
    select,
    shards: shardsFor(wanted, select, guarded),
    why,
  };
}

export const format = ({ tier, api, soak, check, run, groups, select, shards }) =>
  [
    `tier=${tier}`,
    `api=${api}`,
    `soak=${soak}`,
    `check=${check}`,
    `run=${run}`,
    `groups=${groups}`,
    `select=${select}`,
    `shards=${JSON.stringify(shards)}`,
  ].join("\n");

/** The guard's and the fit sweep's themes, and those left to the nightly run. */
function guardLines(out) {
  const shard = out.shards.find((s) => /^(guard|fit)/.test(s.shard));
  if (!shard) return [];
  const themes = /--themes (\S+)/.exec(shard.select)?.[1].split(",");
  if (!themes) return ["", "Guard and fit sweep: every theme."];
  const rest = THEMES.filter((t) => !themes.includes(t));
  return [
    "",
    `Guard and fit sweep: ${themes.join(", ")}.`,
    // A pull request that touches every theme leaves none (#1541).
    ...(rest.length ? [`Left to the nightly run: the guard and the fit sweep in ${rest.join(", ")}.`] : []),
  ];
}

/** What runs and why, as the run's summary (docs/ci.md#tiers). */
export function summary(event, out) {
  const shots = /--shots (\S+)/.exec(out.select)?.[1].split(",");
  const themes = /--themes (\S+)/.exec(out.select)?.[1] ?? "every theme";
  const sizes = out.run === "book"
    ? "1920×1080, portrait 1080×1920 and one 4K shot per layout"
    : "1920×1080 (no portrait, no 4K)";
  return [
    `### demo-stack: ${out.run} run (${event}), tier ${out.tier}`,
    "",
    out.shards.length
      ? `Shards: ${out.shards.map((s) => `\`${s.shard}\` (${s.groups})`).join(", ")}.`
      : "No screenshot shard.",
    ...guardLines(out),
    ...(out.groups.split(",").includes("screens")
      ? [
          "",
          `Screens: ${themes}; ${sizes}; ${/--strips/.test(out.select) ? "with" : "without"} the frame strips; ${shots ? `${shots.length} shots: ${shots.join(", ")}` : "every view"}.`,
        ]
      : []),
    "",
    "Why:",
    ...out.why.map((line) => `- ${line}`),
    "",
  ].join("\n");
}

/**
 * The run for an older version's scripts (the weekly run's step tag, #838), which refuse a group
 * added since: only the groups in `known`, the others named as new. Its screen-diff then lists the
 * head's shots of those as added.
 */
export function forGroups(out, known, rev) {
  const keep = (list) => list.split(",").filter((g) => known.includes(g)).join(",");
  const dropped = out.groups.split(",").filter((g) => g && !known.includes(g));
  if (!dropped.length) return out;
  return {
    ...out,
    groups: keep(out.groups),
    shards: out.shards.flatMap((s) => (keep(s.groups) ? [{ ...s, groups: keep(s.groups) }] : [])),
    why: [...out.why, `new since ${rev}: ${dropped.join(", ")} (its scripts know no such group)`],
  };
}

/**
 * The groups of scripts/demo-screenshots-groups.mjs at a revision, from its own GROUPS. Run in a
 * node of its own, as the file is read from git, not from disk.
 */
export function groupsAt(rev, cwd) {
  const file = execFileSync("git", ["show", `${rev}:scripts/demo-screenshots-groups.mjs`], {
    cwd,
    encoding: "utf8",
  });
  return JSON.parse(
    execFileSync(process.execPath, ["--input-type=module"], {
      input: `${file}\nprocess.stdout.write(JSON.stringify(GROUPS));\n`,
      encoding: "utf8",
    }),
  );
}

// --no-renames: git lists a moved file only under its new path, so a file moved out of a shared
// path into one module would plan that module's tier; both paths must be mapped.
export const changedPaths = (base, cwd) =>
  execFileSync("git", ["diff", "--name-only", "--no-renames", base, "HEAD"], {
    cwd,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);

const { values: opts } = parseArgs({
  options: {
    "self-test": { type: "boolean", default: false },
    event: { type: "string" },
    base: { type: "string" },
    book: { type: "boolean", default: false },
    "same-tree": { type: "boolean", default: false },
    "known-at": { type: "string" },
    summary: { type: "string" },
  },
});
if (opts["self-test"]) {
  const { selftest } = await import("./demo-stack-plan-test.mjs");
  selftest({ plan, format, summary, changedPaths, forGroups, groupsAt });
} else {
  if (!opts.event) {
    console.error(
      "usage: demo-stack-plan.mjs --event EVENT [--base REV] [--book] [--same-tree] [--known-at REV] [--summary FILE] | --self-test",
    );
    process.exit(2);
  }
  let paths = [];
  if (PATH_EVENTS.has(opts.event)) {
    if (!opts.base) {
      console.error(`demo-stack-plan: --base is needed for ${opts.event}`);
      process.exit(2);
    }
    paths = changedPaths(opts.base);
  }
  let out = plan({ event: opts.event, paths, book: opts.book, sameTree: opts["same-tree"] });
  if (opts["known-at"])
    out = forGroups(out, groupsAt(opts["known-at"]), opts["known-at"]);
  if (opts.summary) appendFileSync(opts.summary, summary(opts.event, out));
  console.error(
    `demo-stack-plan: ${opts.event}, ${paths.length} changed paths, tier ${out.tier}`,
  );
  console.log(format(out));
}
