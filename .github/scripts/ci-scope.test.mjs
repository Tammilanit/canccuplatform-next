// Tests of ci-scope.mjs (#1531, docs/ci.md#ci-tiers): a pull request and its queue entry run
// screen's legs only when a changed path is one their tests read, or one the map does not know;
// every other event runs every leg, and the run's summary names what was left to the nightly run.
import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readsScreen, scope, summary } from "./ci-scope.mjs";

const ALL = ["admin", "hello", "screen", "screen-render", "screen:browser-1", "screen:browser-2", "theming"];
const LEGS = ["screen", "screen:browser-1", "screen:browser-2"];
const pr = (...paths) => scope({ event: "pull_request", paths, modules: ALL });

test("a module with no screen leaves screen's legs to the nightly run, and only them", () => {
  const out = pr("modules/admin/src/lanstage_admin/app.py", "modules/hello/src/main.ts");
  assert.deepEqual(out.modules, ["admin", "hello", "screen-render", "theming"]);
  assert.deepEqual(out.left, LEGS);
});

test("docs, other modules and packages, other contracts, deploy's own files and setup leave screen's legs out", () => {
  for (const path of [
    "docs/ci.md",
    "README.md",
    "packages/tourney-core/src/index.ts",
    "packages/kit-py/src/lanstage_kit/x.py",
    "contracts/tournament.md",
    "deploy/Caddyfile",
    "setup/install.sh",
    "scripts/check-naming",
    // Not read by screen's tests (#1531 settled the list from their imports): the renderer is a
    // socket they fake, and theming's code is reached only through the stack.
    "modules/screen-render/src/render.ts",
    "modules/theming/src/studio.ts",
  ])
    assert.deepEqual(pr(path).left, LEGS, path);
});

test("what screen's tests read runs their legs: the module, theming's fonts, the shared packages", () => {
  for (const path of [
    "modules/screen/src/zones.ts",
    "modules/screen/player/src/main.ts",
    "modules/theming/fonts/saira/saira-400.woff2",
    "packages/ui/src/layout-guard.ts",
    "packages/kit-ts/src/index.ts",
    "events/demo/themes/terminal/css/terminal.css",
    "events/demo/live-feed.json",
    "contracts/moments/hype.json",
    "deploy/compose.yml",
    "deploy/compose.test.yml",
    ".github/workflows/ci.yml",
    ".github/actions/check-module/action.yml",
    "scripts/check-module",
  ]) {
    assert.deepEqual(pr(path).modules, ALL, path);
    assert.deepEqual(pr(path).left, [], path);
  }
});

test("a change to one theme runs screen's legs", () => {
  assert.deepEqual(pr("events/demo/themes/cozy-lan/theme.json").modules, ALL);
});

test("a path the map does not know runs them", () => {
  for (const path of ["LICENSE", ".gitignore", "tools/new.sh"]) {
    assert.equal(readsScreen(path), null, path);
    assert.deepEqual(pr(path).modules, ALL, path);
  }
  assert.match(pr("tools/new.sh").why.join("\n"), /tools\/new\.sh: unknown to the map/);
});

test("a queue entry takes its pull request's scope", () => {
  const paths = ["modules/admin/x.py"];
  assert.deepEqual(scope({ event: "merge_group", paths, modules: ALL }), scope({ event: "pull_request", paths, modules: ALL }));
});

test("a push to main that runs and the nightly run take every leg, whatever changed", () => {
  for (const event of ["push", "schedule"]) {
    const out = scope({ event, paths: ["modules/admin/x.py"], modules: ALL });
    assert.deepEqual(out.modules, ALL, event);
    assert.deepEqual(out.left, [], event);
  }
});

test("an unknown event is an error, not a guess", () => {
  assert.throws(() => scope({ event: "release", paths: [], modules: ALL }), /unknown event/);
});

test("the summary names the legs left to the nightly run, or says none was", () => {
  const left = summary("pull_request", pr("modules/admin/x.py"));
  assert.match(left, /Left to the nightly run: `screen`, `screen:browser-1`, `screen:browser-2`/);
  const none = summary("pull_request", pr("modules/screen/src/zones.ts"));
  assert.match(none, /Nothing is left to the nightly run/);
  assert.match(none, /modules\/screen\/src\/zones\.ts: read by screen's tests/);
});

test("the CLI diffs the base against HEAD and prints the legs for $GITHUB_OUTPUT", () => {
  const dir = mkdtempSync(join(tmpdir(), "ci-scope-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    git("init", "-q");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
    mkdirSync(join(dir, "modules/admin"), { recursive: true });
    writeFileSync(join(dir, "modules/admin/x.py"), "x = 1\n");
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "admin");
    const cli = new URL("./ci-scope.mjs", import.meta.url).pathname;
    const file = join(dir, "summary.md");
    const args = ["--event", "pull_request", "--base", "HEAD^1", "--modules", JSON.stringify(ALL), "--summary", file];
    const out = execFileSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });
    assert.equal(out, `modules=${JSON.stringify(["admin", "hello", "screen-render", "theming"])}\n`);
    assert.match(readFileSync(file, "utf8"), /Left to the nightly run/);
    const bare = spawnSync(process.execPath, [cli, "--event", "pull_request"], { cwd: dir, encoding: "utf8" });
    assert.equal(bare.status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
