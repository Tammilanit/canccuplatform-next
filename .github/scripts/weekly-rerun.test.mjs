// Tests of weekly-rerun.mjs (docs/ci.md#weekly, #1345): what a rerun of a pull request's weekly
// screens shoots again, and what it keeps from the attempt before.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { failures, plan } from "./weekly-rerun.mjs";

const SCRIPT = new URL("weekly-rerun.mjs", import.meta.url).pathname;
const WEEKLY = readFileSync(new URL("../workflows/weekly.yml", import.meta.url), "utf8");

const GROUPS = ["admin", "screens", "pizza", "guard"];
const LISTED = new Map([
  ["admin", new Set(["admin-home", "admin-people"])],
  ["screens", new Set(["pulse-esports-1920x1080", "pulse-cozy-1920x1080", "claim-strip-1-esports-1920x1080"])],
  ["pizza", new Set(["pizza-menu"])],
  ["guard", new Set()],
]);
// The views a FAIL line may name instead of a shot: a strip that failed as a whole.
const isView = (name) => name === "claim-strip-esports-1920x1080";
const base = { groups: GROUPS, select: "", listed: LISTED, isView };

test("failures: the name before the first ': ' of each FAIL line, once each", () => {
  const log = [
    "ok   admin-home.png http://demo.localhost/admin/",
    "FAIL pulse-cozy-1920x1080: text too small: 12 px",
    "FAIL guard esports: 2 problems",
    "FAIL the run of show's day: HTTP 500",
    "FAIL pulse-cozy-1920x1080: again",
    "demo-screenshots: 3 failed",
  ].join("\n");
  assert.deepEqual(failures(log), ["pulse-cozy-1920x1080", "guard esports", "the run of show's day"]);
});

test("no finished attempt before: the whole run", () => {
  for (const status of [null, "", "garbage"]) {
    const out = plan({ ...base, status, log: "" });
    assert.equal(out.mode, "full", String(status));
    assert.match(out.why, /no finished/);
  }
});

test("an attempt whose shots all passed is reused whole", () => {
  assert.equal(plan({ ...base, status: "0", log: "ok   admin-home.png x" }).mode, "reuse");
});

test("a failed shot of a page group shoots that group again, and the shot's PNG is replaced", () => {
  const out = plan({ ...base, status: "1", log: "FAIL admin-people: http://x: timeout\n" });
  assert.equal(out.mode, "some");
  assert.deepEqual(out.groups, ["admin"]);
  assert.deepEqual(out.pngs, ["admin-people"]);
  assert.equal(out.select, "");
});

test("a failed screen shot shoots only that shot, with the run's other screen options", () => {
  const out = plan({
    ...base,
    status: "1",
    select: "--themes esports,cozy-lan --strips --shots pulse-esports-1920x1080,pulse-cozy-1920x1080",
    log: "FAIL pulse-cozy-1920x1080: too small\nFAIL pizza-menu: 502\n",
  });
  assert.equal(out.mode, "some");
  assert.deepEqual(out.groups, ["screens", "pizza"]);
  assert.equal(out.select, "--themes esports,cozy-lan --strips --shots pulse-cozy-1920x1080");
  assert.deepEqual(out.pngs, ["pulse-cozy-1920x1080", "pizza-menu"]);
});

test("a failed screen view (no PNG of that name) shoots the view; its PNGs are overwritten", () => {
  const out = plan({ ...base, status: "1", log: "FAIL claim-strip-esports-1920x1080: no frame\n" });
  assert.equal(out.mode, "some");
  assert.deepEqual(out.groups, ["screens"]);
  assert.equal(out.select, "--shots claim-strip-esports-1920x1080");
  assert.deepEqual(out.pngs, []);
});

test("a failure named by its group shoots that group whole, with the shard's own choice", () => {
  const select = "--themes esports --shots pulse-esports-1920x1080";
  const guard = plan({ ...base, status: "1", select, log: "FAIL guard esports: 2 problems\n" });
  // The guard's themes and part, and the pages' --book, are in the shard's choice (#1550).
  assert.deepEqual([guard.mode, guard.groups, guard.select], ["some", ["guard"], select]);
  const screens = plan({
    ...base,
    status: "1",
    select,
    log: "FAIL screens: page crashed\nFAIL pulse-esports-1920x1080: too small\n",
  });
  assert.deepEqual([screens.mode, screens.groups, screens.select], ["some", ["screens"], select]);
});

test("a failed screen shot of a screens half is shot again alone: --part would cut the named shots too", () => {
  const select = "--strips --book --part 2/2";
  const out = plan({ ...base, groups: ["screens"], status: "1", select, log: "FAIL pulse-cozy-1920x1080: small\n" });
  assert.deepEqual([out.mode, out.groups, out.select], ["some", ["screens"], "--strips --book --shots pulse-cozy-1920x1080"]);
  const guard = plan({ ...base, groups: ["guard"], status: "1", select, log: "FAIL guard esports x: y\n" });
  assert.equal(guard.select, select, "a guard half runs its own half again");
});

test("a guard line, which the guard and the fit sweep both print, shoots both of them again", () => {
  const groups = ["screens", "guard", "fit"];
  const listed = new Map(groups.map((g) => [g, new Set()]));
  for (const log of ["FAIL guard esports 1920x1080 pulse: 2 problems\n", "FAIL guard: expected to fail until #1\n"]) {
    const out = plan({ ...base, groups, listed, status: "1", log });
    assert.deepEqual([out.mode, out.groups], ["some", ["guard", "fit"]], log);
  }
  const fitOnly = plan({ ...base, groups: ["fit"], listed, status: "1", log: "FAIL guard esports x: y\n" });
  assert.deepEqual([fitOnly.mode, fitOnly.groups], ["some", ["fit"]]);
});

test("a failure that names no shot, view or group, or an error line, shoots the whole run again", () => {
  for (const log of [
    "FAIL the run of show's day: HTTP 500\n",
    "FAIL guest: refused\n",
    "FAIL admin-home: 500\nerror: admin's dev seed failed\n",
    "error: could not install playwright-core\n",
    // Failed with nothing named: the stack, the smoke or the wrapper broke.
    "ok   admin-home.png x\n",
  ]) {
    const out = plan({ ...base, status: "1", log });
    assert.equal(out.mode, "full", log);
  }
  // A screen view counts only when the run took the screens.
  const out = plan({ ...base, groups: ["admin"], status: "1", log: "FAIL claim-strip-esports-1920x1080: x\n" });
  assert.equal(out.mode, "full");
});

test("the CLI reads the record the step left, lists the shots with the wrapper's dry run and prints the plan", () => {
  const dir = mkdtempSync(join(tmpdir(), "lanstage-weekly-rerun-"));
  try {
    // A wrapper whose dry run lists admin's two pages and the screens' named shots.
    const wrapper = join(dir, "demo-screenshots");
    writeFileSync(
      wrapper,
      `#!/usr/bin/env bash
echo "$*" >> "${dir}/calls"
case "$*" in
  *"--groups admin"*) printf '  admin-home.png  http://x/admin/\\n  admin-people.png  http://x/admin/people\\n' ;;
  *"--groups screens"*"--shots pulse-cozy-1920x1080"*) printf '  pulse-cozy-1920x1080.png  http://x/screen/  (a paired screen)\\n' ;;
  *"--groups screens"*) printf '  pulse-esports-1920x1080.png  http://x/screen/  (a paired screen)\\n' ;;
esac
`,
    );
    chmodSync(wrapper, 0o755);
    const shots = join(dir, "shots");
    const run = (args) =>
      execFileSync(process.execPath, [SCRIPT, "--dir", shots, "--wrapper", wrapper, ...args], { encoding: "utf8" });
    // No record (the download found nothing): the whole run.
    assert.match(run(["--groups", "admin,screens"]), /^mode=full$/m);
    execFileSync("mkdir", ["-p", shots]);
    writeFileSync(join(shots, "shots-run.status"), "1\n");
    writeFileSync(join(shots, "shots-run.log"), "FAIL admin-people: timeout\nFAIL pulse-cozy-1920x1080: small\n");
    const summary = join(dir, "summary.md");
    const out = run(["--groups", "admin,screens", "--select=--themes cozy-lan --part 1/2", "--summary", summary]);
    assert.match(out, /^mode=some$/m);
    assert.match(out, /^groups=admin,screens$/m);
    assert.match(out, /^select=--themes cozy-lan --shots pulse-cozy-1920x1080$/m);
    assert.match(out, /^pngs=admin-people$/m);
    assert.match(readFileSync(summary, "utf8"), /2 failed/);
    // The screens' list is the run's own choice, its options passed to the wrapper as words.
    const calls = readFileSync(join(dir, "calls"), "utf8");
    assert.match(calls, /--dry-run --groups screens --themes cozy-lan --part 1\/2\n/);
    // Whether a FAIL name is a view asks the whole choice: --part could leave that view out.
    assert.match(calls, /--dry-run --groups screens --themes cozy-lan --shots pulse-cozy-1920x1080\n/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("weekly.yml reshoots only on a pull request's rerun, from the previous attempt's artifact, and leaves the record", () => {
  const m = /\n  screens:\n((?:(?:    .*)?\n)+)/.exec(WEEKLY);
  assert.ok(m, "weekly.yml has the job screens");
  const screens = m[1];
  const rerun = "github.event_name == 'pull_request' && github.run_attempt != '1'";
  assert.ok(screens.split(rerun).length >= 3, "the download and the plan run only on a pull request's rerun");
  assert.match(screens, /uses: actions\/download-artifact@v4\n(?:.*\n)*? +name: weekly-screenshots-\$\{\{ matrix\.side \}\}-\$\{\{ matrix\.shard \}\}\n/);
  assert.match(screens, /weekly-rerun\.mjs/);
  assert.match(screens, /shots-run\.status/);
  assert.match(screens, /shots-run\.log/);
});

/** The `run: |` script of the screens job's step `name`, unindented. */
function stepScript(name) {
  const m = new RegExp(`\\n      - name: ${name}\\n(?:        (?!run:).*\\n)*        run: \\|\\n((?:(?:          .*)?\\n)+)`).exec(WEEKLY);
  assert.ok(m, `weekly.yml has the step ${name} with a run: | script`);
  return m[1].replace(/^ {10}/gm, "");
}

test("the screenshots step fails, and records 1, when the wrapper fails behind its tee", () => {
  const script = stepScript("The screenshots");
  assert.match(WEEKLY, /^defaults:\n  run:\n    shell: bash$/m, "weekly.yml runs its steps in bash with pipefail");
  for (const [mode, code] of [["full", 1], ["full", 0], ["some", 1]]) {
    const dir = mkdtempSync(join(tmpdir(), "lanstage-weekly-step-"));
    try {
      mkdirSync(join(dir, "scripts"));
      mkdirSync(join(dir, "screenshots"));
      const wrapper = join(dir, "scripts", "demo-screenshots");
      writeFileSync(wrapper, `#!/usr/bin/env bash\necho "FAIL admin-people: boom"\nexit ${code}\n`);
      chmodSync(wrapper, 0o755);
      // weekly.yml's `defaults: run: shell: bash` (workflow-shell.mjs, #1358): GitHub runs it as
      // `bash --noprofile --norc -eo pipefail {0}`, and the tee relies on that pipefail.
      const env = { ...process.env, RUNNER_TEMP: dir, EVENT: "pull_request", SIDE: "head", MODE: mode };
      Object.assign(env, { SHARD_GROUPS: "admin", SHARD_SELECT: "", RERUN_GROUPS: "admin", RERUN_SELECT: "", RERUN_PNGS: "" });
      let exit = 0;
      try {
        execFileSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], { cwd: dir, env, stdio: "pipe" });
      } catch (err) {
        exit = err.status;
      }
      assert.equal(exit, code, `${mode}: the step's exit`);
      const status = join(dir, "screenshots", "shots-run.status");
      assert.ok(existsSync(status), `${mode}: the status is written`);
      assert.equal(readFileSync(status, "utf8").trim(), String(code), `${mode}: the recorded status`);
      assert.match(readFileSync(join(dir, "screenshots", "shots-run.log"), "utf8"), /FAIL admin-people/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("the screenshots step shoots its shard's groups with the shard's choice, on every event", () => {
  const script = stepScript("The screenshots");
  for (const [event, mode, groups, want] of [
    ["schedule", "", "screens", "--groups screens --strips --book --part 1/2 http://127.0.0.1 screenshots"],
    ["pull_request", "full", "screens", "--groups screens --strips --book --part 1/2 http://127.0.0.1 screenshots"],
    ["pull_request", "some", "screens", "--groups screens --shots pulse-cozy-1920x1080 http://127.0.0.1 screenshots"],
  ]) {
    const dir = mkdtempSync(join(tmpdir(), "lanstage-weekly-step-"));
    try {
      mkdirSync(join(dir, "scripts"));
      const wrapper = join(dir, "scripts", "demo-screenshots");
      writeFileSync(wrapper, `#!/usr/bin/env bash\necho "$*" > "${dir}/args"\n`);
      chmodSync(wrapper, 0o755);
      const env = { ...process.env, RUNNER_TEMP: dir, EVENT: event, MODE: mode, SHARD_GROUPS: groups };
      Object.assign(env, { SHARD_SELECT: "--strips --book --part 1/2", RERUN_GROUPS: groups });
      Object.assign(env, { RERUN_SELECT: "--shots pulse-cozy-1920x1080", RERUN_PNGS: "" });
      execFileSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], { cwd: dir, env, stdio: "pipe" });
      assert.equal(readFileSync(join(dir, "args"), "utf8").trim(), want, `${event} ${mode}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});
