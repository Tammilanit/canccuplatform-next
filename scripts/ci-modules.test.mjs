// Tests of scripts/ci-modules.mjs (#1093): which module legs CI runs for a pull request's changed
// paths. Run by `modules (list)` before it plans (node --test scripts/ci-modules.test.mjs).
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { affected, gitMentions, summary } from "./ci-modules.mjs";

// The legs scripts/check-module --list prints: screen's browser tests run in legs of their own.
const LEGS = [
  "admin",
  "bot",
  "hello",
  "matches",
  "moments",
  "pizza",
  "screen",
  "screen-render",
  "screen:browser-1",
  "screen:browser-2",
  "tenants",
  "theming",
  "tournament",
];

// A repo's files and what each names: `mentions(key)` lists the files whose text holds key.
const FILES = {
  "modules/pizza/package.json": "file:../../packages/kit-ts file:../../packages/ui",
  "modules/screen/package.json": "file:../../packages/kit-ts file:../../packages/ui",
  "modules/theming/package.json": "file:../../packages/kit-ts file:../../packages/ui",
  "modules/hello/package.json": "file:../../packages/kit-ts",
  "modules/matches/package.json": "file:../../packages/kit-ts file:../../packages/tourney-core",
  "modules/tournament/package.json": "file:../../packages/tourney-core packages/ui",
  "modules/admin/pyproject.toml": "file:../../packages/kit-py packages/ui",
  "modules/tenants/pyproject.toml": "file:../../packages/kit-py",
  "modules/moments/test/topic.test.ts": "contracts/notify.md",
  "modules/pizza/test/topic.test.ts": "contracts/notify.md",
  "modules/moments/test/rules.test.ts": 'contract("games.md")',
  "modules/theming/src/schema.ts": "contracts/theme.schema.json",
  "modules/screen/test/scenes.test.ts": "contracts/moments/follow-the-day.json",
  "contracts/screen.openapi.yaml": "$ref: common.openapi.yaml",
  "modules/screen/test/contract.test.ts": "contracts/screen.openapi.yaml",
  "modules/theming/test/css.test.ts": "events/demo/themes/",
  // kit-py serves ui's sheets: a ui change reaches kit-py's modules.
  "packages/kit-py/src/ui.py": "packages/ui",
  // Prose that links on: never followed, or every module would run.
  "contracts/README.md": "notify.md, games.md, packages/ui, see README.md",
  "packages/ui/README.md": "packages/kit-ts, contracts/screen.md",
  "modules/hello/README.md": "README.md",
  "modules/tenants/tests/test_access.py": "events/demo/profile.yaml",
};
const mentions = (key) =>
  Object.entries(FILES)
    .filter(([, text]) => text.includes(key))
    .map(([path]) => path);
const pr = (...paths) =>
  affected({ event: "pull_request", paths, legs: LEGS, mentions }).legs;

test("a docs-only change runs no module", () => {
  assert.deepEqual(pr("docs/ci.md", "AGENTS.md", "docs/decisions/0030-x.md"), []);
});

test("a pizza-only change runs pizza, and admin, whose role test reads every module's src", () => {
  assert.deepEqual(pr("modules/pizza/src/orders.ts", "modules/pizza/test/orders.test.ts"), [
    "admin",
    "pizza",
  ]);
  assert.deepEqual(pr("modules/pizza/README.md"), ["pizza"]);
});

test("a theming font runs theming and screen, whose browser tests load it", () => {
  assert.deepEqual(pr("modules/theming/fonts/press-jersey/press-start-2p-400.woff2"), [
    "screen",
    "screen:browser-1",
    "screen:browser-2",
    "theming",
  ]);
});

test("the event-bucket doc runs admin, whose help page serves it; other docs run nothing", () => {
  assert.deepEqual(pr("docs/operations/event-bucket.md"), ["admin"]);
  assert.deepEqual(pr("docs/operations/other.md", "docs/event-bucket.md"), []);
});

test("a screen change runs its unit leg and both browser legs", () => {
  assert.deepEqual(pr("modules/screen/test/zones.test.ts"), [
    "screen",
    "screen:browser-1",
    "screen:browser-2",
  ]);
});

test("a packages/ui change runs the modules that use ui, and admin for its src", () => {
  assert.deepEqual(pr("packages/ui/src/tokens.css"), [
    "admin",
    "pizza",
    "screen",
    "screen:browser-1",
    "screen:browser-2",
    "tenants",
    "theming",
    "tournament",
  ]);
  assert.deepEqual(pr("packages/tourney-core/README.md"), ["matches", "tournament"]);
});

test("a path the map does not know runs every module", () => {
  for (const path of ["Makefile", "setup/install.sh", "events/other/x.yaml"])
    assert.deepEqual(pr("docs/ci.md", path), LEGS, path);
});

test("deploy, scripts and the workflows run every module", () => {
  for (const path of [
    "deploy/compose.yml",
    "scripts/check-module",
    "scripts/ci-modules.mjs",
    ".github/workflows/ci.yml",
    ".github/actions/check-module/action.yml",
  ])
    assert.deepEqual(pr(path), LEGS, path);
});

test("a contract runs the modules that name it, through the contracts that name it, and admin", () => {
  assert.deepEqual(pr("contracts/notify.md"), ["admin", "moments", "pizza"]);
  assert.deepEqual(pr("contracts/games.md"), ["admin", "moments"]);
  assert.deepEqual(pr("contracts/moments/follow-the-day.json"), [
    "admin",
    "screen",
    "screen:browser-1",
    "screen:browser-2",
  ]);
  assert.deepEqual(pr("contracts/common.openapi.yaml"), [
    "admin",
    "screen",
    "screen:browser-1",
    "screen:browser-2",
  ]);
});

test("the demo event runs the modules whose files name it", () => {
  assert.deepEqual(pr("events/demo/themes/arcade/theme.yaml"), ["tenants", "theming"]);
});

test("a module folder without checks runs nothing; a module of its own only itself", () => {
  assert.deepEqual(pr("modules/cast/README.md"), []);
  assert.deepEqual(pr("modules/tenants/tests/test_x.py"), ["tenants"]);
});

test("the merge queue, a push to main and the nightly run keep every module", () => {
  for (const event of ["merge_group", "push", "schedule", "workflow_dispatch"])
    assert.deepEqual(
      affected({ event, paths: ["docs/ci.md"], legs: LEGS, mentions }).legs,
      LEGS,
      event,
    );
});

test("an unknown event is an error, not a silent full or empty run", () => {
  assert.throws(() => affected({ event: "release", paths: [], legs: LEGS, mentions }), /release/);
});

test("the summary names each path and what it runs", () => {
  const out = affected({
    event: "pull_request",
    paths: ["modules/pizza/src/a.ts", "docs/ci.md"],
    legs: LEGS,
    mentions,
  });
  const text = summary("pull_request", out, LEGS);
  assert.match(text, /2 of 13 module legs/);
  assert.match(text, /- `modules\/pizza\/src\/a.ts`: admin, pizza/);
  assert.match(text, /- `docs\/ci.md`: none/);
});

test("gitMentions lists the tracked files of modules, packages and contracts that name a key", () => {
  const dir = mkdtempSync(join(tmpdir(), "ci-modules-"));
  try {
    const put = (path, text) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    put("modules/a/src/x.ts", "contracts/notify.md");
    put("contracts/b.md", "see notify.md");
    put("docs/c.md", "notify.md");
    put("modules/d/x.ts", "nothing");
    const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
    git("init", "-q");
    git("add", ".");
    assert.deepEqual(gitMentions(dir)("notify.md"), ["contracts/b.md", "modules/a/src/x.ts"]);
    assert.deepEqual(gitMentions(dir)("no-such-key"), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
