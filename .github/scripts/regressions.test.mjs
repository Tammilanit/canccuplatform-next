// Tests of regressions.mjs (docs/ci.md#regressions): which failures a scheduled run reports, and
// that each files one `regression` issue, or comments on the open one, against a fake `gh`.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { dryRun, failuresOf, run } from "./regressions.mjs";
import { fakeGh } from "./fake-gh.mjs";

const T = "2026-11-16T02:31:07.1234567Z";
const log = (...lines) => lines.map((l) => `${T} ${l}`).join("\n");
const API_LOG = log(
  "ok   hello health through Caddy is ok",
  "FAIL PUT settings with the current version saves (HTTP 500)",
  '{"error":"internal"}',
  "ok   unknown module is 404 not_found",
  "FAIL the push channel's latency",
  "p95 1.4 s",
  "demo-stack-test: tests failed",
  "##[error]Process completed with exit code 1.",
);
const job = (id, name, conclusion = "failure") => ({ id, name, conclusion });

test("each FAIL line of a failed job is one failure, named without its HTTP status, with its output", () => {
  const got = failuresOf([job(1, "demo-stack (api)")], { 1: API_LOG }, { perTest: true });
  assert.deepEqual(
    got.map((f) => f.name),
    ["PUT settings with the current version saves", "the push channel's latency"],
  );
  assert.match(got[0].output, /HTTP 500\)\n\{"error":"internal"\}$/);
  assert.doesNotMatch(got[0].output, /unknown module/, "the output stops at the next test");
  assert.match(got[1].output, /p95 1\.4 s/);
  assert.doesNotMatch(got[1].output, /2026-11-16T/, "timestamps are stripped");
});

test("a failed job with no FAIL line is one failure named after the job, with its log's tail", () => {
  const stackLog = log("Starting stack", "container lanstage-admin-1 is unhealthy");
  const got = failuresOf([job(2, "demo-stack (shots pages)")], { 2: stackLog }, { perTest: true });
  assert.equal(got.length, 1);
  assert.equal(got[0].name, "demo-stack (shots pages)");
  assert.match(got[0].output, /unhealthy/);
});

test("passed, skipped and ignored jobs are not failures, and a test failing in two jobs is one", () => {
  const shots = log("FAIL the push channel's latency", "again");
  const got = failuresOf(
    [job(1, "demo-stack (api)"), job(3, "demo-stack (soak)"), job(4, "demo-stack"), job(5, "plan", "success"), job(6, "x", "skipped")],
    { 1: API_LOG, 3: shots, 4: log("FAIL aggregate") },
    { perTest: true, ignore: ["demo-stack"] },
  );
  assert.deepEqual(
    got.map((f) => f.name),
    ["PUT settings with the current version saves", "the push channel's latency"],
  );
  assert.match(got[1].output, /demo-stack \(soak\)/, "the output names every job it failed in");
});

test("per part (the weekly run), a failed job is one failure under its own name, FAIL lines or not", () => {
  const got = failuresOf([job(1, "upgrade")], { 1: API_LOG }, { perTest: false, prefix: "weekly: " });
  assert.deepEqual(got.map((f) => f.name), ["weekly: upgrade"]);
  assert.match(got[0].output, /FAIL PUT settings/);
});

const SHA = "c".repeat(40);
const GREEN = "a".repeat(40);
function repo({ issues = [], green = GREEN, jobs = [job(1, "demo-stack (api)"), job(4, "demo-stack")] } = {}) {
  return fakeGh({
    "repos/o/r/actions/runs/77/jobs": { jobs },
    "repos/o/r/actions/jobs/1/logs": API_LOG,
    "repos/o/r/actions/jobs/4/logs": log("::error::api is failure"),
    "repos/o/r/actions/workflows/demo-stack.yml/runs": (q) => {
      assert.equal(q.get("status"), "success");
      assert.equal(q.get("event"), "schedule");
      return { workflow_runs: green ? [{ id: 70, head_sha: green }] : [] };
    },
    [`repos/o/r/compare/${GREEN}...${SHA}`]: {
      commits: [
        { sha: "b".repeat(40), commit: { message: "fix(admin): settings save\n\nbody" } },
        { sha: SHA, commit: { message: "feat(screen): push" } },
      ],
    },
    "repos/o/r/issues": issues,
  });
}
const env = {
  REPO: "o/r",
  RUN_ID: "77",
  SHA,
  WORKFLOW: "demo-stack.yml",
  EVENT: "schedule",
  IGNORE: "demo-stack",
};
const created = (gh) => gh.writes.filter((w) => w[0] === "issue" && w[1] === "create");
const arg = (w, flag) => w[w.indexOf(flag) + 1];

test("a failing nightly test files one regression issue, with its output and the commits since green", () => {
  const gh = repo();
  const got = run({ gh, env });
  assert.deepEqual(got, [
    { name: "PUT settings with the current version saves", filed: 100 },
    { name: "the push channel's latency", filed: 100 },
  ]);
  const [first] = created(gh);
  assert.equal(arg(first, "--title"), "regression: PUT settings with the current version saves");
  assert.equal(arg(first, "--label"), "regression", "labelled regression, never ready");
  const body = arg(first, "--body");
  assert.match(body, /\{"error":"internal"\}/);
  assert.match(body, /actions\/runs\/77/);
  assert.match(body, /bbbbbbb fix\(admin\): settings save\n/);
  assert.match(body, /ccccccc feat\(screen\): push/);
  assert.match(body, /<!-- lanstage-regression: PUT settings with the current version saves -->/);
});

test("the same failure the next night comments on the open issue instead of filing again", () => {
  const open = {
    number: 41,
    title: "regression: the push channel's latency",
    body: "...\n<!-- lanstage-regression: the push channel's latency -->",
  };
  const gh = repo({ issues: [open] });
  const got = run({ gh, env });
  assert.deepEqual(got[1], { name: "the push channel's latency", commented: 41 });
  assert.equal(created(gh).length, 1, "only the other test files an issue");
  const comment = gh.writes.find((w) => w[0] === "issue" && w[1] === "comment");
  assert.equal(comment[2], "41");
  assert.match(arg(comment, "--body"), /p95 1\.4 s/);
});

test("a screenshot failing with another error the next night keeps its name and comments on the open issue", () => {
  const night = (err) =>
    log(`FAIL settings: http://demo.localhost/admin/settings: ${err}`, "  at page.goto", "screenshots: 1 failed");
  const first = failuresOf([job(1, "demo-stack (shots pages)")], { 1: night("page.goto: Timeout 30000ms exceeded.") }, { perTest: true });
  const second = failuresOf([job(1, "demo-stack (shots pages)")], { 1: night("locator.waitFor: 502 Bad Gateway") }, { perTest: true });
  assert.deepEqual([first[0].name, second[0].name], ["settings", "settings"]);
  assert.match(second[0].output, /FAIL settings: http:\/\/demo\.localhost\/admin\/settings: locator\.waitFor: 502/, "the full line stays in the output");

  const open = { number: 52, title: "regression: settings", body: "...\n<!-- lanstage-regression: settings -->" };
  const gh = fakeGh({
    "repos/o/r/actions/runs/77/jobs": { jobs: [job(1, "demo-stack (shots pages)")] },
    "repos/o/r/actions/jobs/1/logs": night("locator.waitFor: 502 Bad Gateway"),
    "repos/o/r/actions/workflows/demo-stack.yml/runs": { workflow_runs: [] },
    "repos/o/r/issues": [open],
  });
  assert.deepEqual(run({ gh, env }), [{ name: "settings", commented: 52 }]);
  assert.equal(created(gh).length, 0, "no second issue for the same shot");
  const comment = gh.writes.find((w) => w[0] === "issue" && w[1] === "comment");
  assert.match(arg(comment, "--body"), /locator\.waitFor: 502 Bad Gateway/);
});

test("a new screenshot failure is titled by the shot's name alone, with the full FAIL line in its body", () => {
  const gh = fakeGh({
    "repos/o/r/actions/runs/77/jobs": { jobs: [job(1, "demo-stack (shots front)")] },
    "repos/o/r/actions/jobs/1/logs": log("FAIL screens: browserType.launch: Executable doesn't exist"),
    "repos/o/r/actions/workflows/demo-stack.yml/runs": { workflow_runs: [] },
    "repos/o/r/issues": [],
  });
  assert.deepEqual(run({ gh, env }), [{ name: "screens", filed: 100 }]);
  const [issue] = created(gh);
  assert.equal(arg(issue, "--title"), "regression: screens");
  assert.match(arg(issue, "--body"), /FAIL screens: browserType\.launch: Executable doesn't exist/);
  assert.match(arg(issue, "--body"), /<!-- lanstage-regression: screens -->/);
});

test("without a green run yet the issue says so instead of listing commits", () => {
  const gh = repo({ green: null });
  run({ gh, env });
  assert.match(arg(created(gh)[0], "--body"), /no green run of demo-stack\.yml yet/);
});

test("a run where nothing failed files nothing", () => {
  const gh = repo({ jobs: [job(1, "demo-stack (api)", "success")] });
  assert.deepEqual(run({ gh, env }), []);
  assert.deepEqual(gh.writes, []);
});

test("log text cannot mention people or close the code block", () => {
  const gh = fakeGh({
    "repos/o/r/actions/runs/77/jobs": { jobs: [job(1, "audit")] },
    "repos/o/r/actions/jobs/1/logs": log("see @someone", "```", "done"),
    "repos/o/r/actions/workflows/weekly.yml/runs": { workflow_runs: [] },
    "repos/o/r/issues": [],
  });
  run({ gh, env: { ...env, WORKFLOW: "weekly.yml", PER: "job", PREFIX: "weekly: " } });
  const body = arg(created(gh)[0], "--body");
  assert.doesNotMatch(body, /@someone/);
  assert.equal(body.split("```").length, 3, "one code block, opened and closed");
});

test("the last green run is read from one page, not by walking every green run", () => {
  const gh = repo();
  const calls = [];
  const spy = (args) => (calls.push(args), gh(args));
  spy.writes = gh.writes;
  run({ gh: spy, env });
  const runs = calls.filter((c) => c.at(-1).includes("/workflows/demo-stack.yml/runs"));
  assert.equal(runs.length, 1);
  assert.ok(!runs[0].includes("--paginate"), "per_page=1 with --paginate pages through all of them");
  assert.match(runs[0].at(-1), /per_page=1\b/);
});

test("commit subjects cannot mention people, in a new issue or a comment on the open one", () => {
  const open = { number: 41, body: "<!-- lanstage-regression: the push channel's latency -->" };
  const gh = repo({ issues: [open] });
  const compare = `repos/o/r/compare/${GREEN}...${SHA}`;
  const answers = { [compare]: { commits: [{ sha: "b".repeat(40), commit: { message: "fix(ci): thanks @someone" } }] } };
  const wrapped = (args) => (args.at(-1) === compare ? JSON.stringify(answers[compare]) : gh(args));
  wrapped.writes = gh.writes;
  run({ gh: wrapped, env });
  const issue = arg(created(gh)[0], "--body");
  const comment = arg(gh.writes.find((w) => w[0] === "issue" && w[1] === "comment"), "--body");
  for (const body of [issue, comment]) {
    assert.match(body, /bbbbbbb fix\(ci\): thanks @​someone/);
    assert.doesNotMatch(body, /@someone/);
  }
});

test("a compare call that fails (history rewritten, rate limit) still files the night's failures", () => {
  const gh = repo();
  const failing = (args) => {
    if (args.at(-1).startsWith("repos/o/r/compare/")) throw new Error("gh: Not Found (HTTP 404)");
    return gh(args);
  };
  failing.writes = gh.writes;
  const got = run({ gh: failing, env });
  assert.equal(got.length, 2);
  const body = arg(created(gh)[0], "--body");
  assert.match(body, /commits unknown/i);
  assert.match(body, /aaaaaaa/, "names the green run it could not compare with");
});

test("IGNORE as the weekly report builds it, with empty entries and spaces, leaves out the knock-on parts", () => {
  const gh = fakeGh({
    "repos/o/r/actions/runs/77/jobs": { jobs: [job(1, "screens (base)"), job(2, "screen-diff"), job(3, "mutation-score")] },
    "repos/o/r/actions/jobs/1/logs": log("FAIL settings: timeout"),
    "repos/o/r/actions/jobs/3/logs": log("::error::no stryker report"),
    "repos/o/r/actions/workflows/weekly.yml/runs": { workflow_runs: [] },
    "repos/o/r/issues": [],
  });
  const got = run({ gh, env: { ...env, WORKFLOW: "weekly.yml", PER: "job", PREFIX: "weekly: ", IGNORE: ", screen-diff" } });
  assert.deepEqual(got.map((r) => r.name), ["weekly: screens (base)", "weekly: mutation-score"]);
});

// A job that hits its `timeout-minutes` ends `cancelled`, like one a person or a newer run
// cancels; only its check run's annotation tells them apart (#1550).
const LIMIT = "The job has exceeded the maximum execution time of 1h30m0s";
const annotations = (...messages) => messages.map((message) => ({ annotation_level: "failure", message }));
function limitRepo({ jobs, notes = {}, logs = {} }) {
  return fakeGh({
    "repos/o/r/actions/runs/77/jobs": { jobs },
    ...Object.fromEntries(Object.entries(notes).map(([id, n]) => [`repos/o/r/check-runs/${id}/annotations`, n])),
    ...Object.fromEntries(Object.entries(logs).map(([id, l]) => [`repos/o/r/actions/jobs/${id}/logs`, l])),
    "repos/o/r/actions/workflows/weekly.yml/runs": { workflow_runs: [] },
    "repos/o/r/actions/workflows/demo-stack.yml/runs": { workflow_runs: [] },
    "repos/o/r/issues": [],
  });
}
const weekly = { ...env, WORKFLOW: "weekly.yml", PER: "job", PREFIX: "weekly: ", IGNORE: "" };

test("a job cut at its time limit, cancelled or timed out, files its issue with the job's name and link", () => {
  const url = (id) => `https://github.com/o/r/actions/runs/77/job/${id}`;
  const gh = limitRepo({
    jobs: [
      { ...job(5, "screens (head screens-1)", "cancelled"), html_url: url(5) },
      { ...job(6, "soak", "timed_out"), html_url: url(6) },
    ],
    notes: { 5: annotations(LIMIT, "The operation was canceled.") },
    logs: { 5: log("ok   theming-default-screen-dashboard-1920x1080.png x"), 6: log("soak: hour 100 of 168") },
  });
  const got = run({ gh, env: weekly });
  assert.deepEqual(got, [
    { name: "weekly: screens (head screens-1)", filed: 100 },
    { name: "weekly: soak", filed: 100 },
  ]);
  const [screens, soak] = created(gh).map((w) => arg(w, "--body"));
  assert.match(screens, /\[screens \(head screens-1\)\]\(https:\/\/github\.com\/o\/r\/actions\/runs\/77\/job\/5\): stopped at its time limit \(The job has exceeded the maximum execution time of 1h30m0s\)/);
  assert.match(screens, /theming-default-screen-dashboard/, "with its log's tail");
  assert.match(soak, /\[soak\]\(https:\/\/github\.com\/o\/r\/actions\/runs\/77\/job\/6\): stopped at its time limit/);
});

test("a nightly shard cut at its limit files its FAIL lines and itself, by the job's name", () => {
  const gh = limitRepo({
    jobs: [job(9, "demo-stack (shots screens-1)", "cancelled")],
    notes: { 9: annotations(LIMIT) },
    logs: { 9: log("FAIL pulse-cozy-1920x1080: too small", "ok   next.png x") },
  });
  const got = run({ gh, env: { ...env, IGNORE: "" } });
  assert.deepEqual(got.map((r) => r.name), ["demo-stack (shots screens-1)", "pulse-cozy-1920x1080"]);
});

test("a job cancelled by a person or a newer run files nothing; one whose annotations cannot be read is filed", () => {
  const gh = limitRepo({
    jobs: [job(1, "screens (head pages)", "cancelled"), job(2, "a11y", "cancelled"), job(3, "audit", "cancelled")],
    notes: {
      1: annotations("The run was canceled by @someone."),
      2: annotations("Canceling since a higher priority waiting request for weekly-schedule exists"),
    },
    logs: { 3: log("npm audit") },
  });
  assert.deepEqual(run({ gh, env: weekly }), [{ name: "weekly: audit", filed: 100 }]);
  assert.match(arg(created(gh)[0], "--body"), /\[audit\]\(.*\/job\/3\): cancelled, and its annotations, which say why, could not be read/);
});

// A job's log as the runners' `gh` (2.8x and later) treats it: it refuses a body holding terminal
// escape sequences unless `--allow-escape-sequences` is passed (#1532). An older `gh` lacks the flag.
const ESC = "\x1b";
const COLOURED = log(`${ESC}[31mFAIL${ESC}[0m settings: ${ESC}[1mtimeout${ESC}[0m`, `${ESC}[2K  at page.goto`);
function logsGh(gh, { knowsFlag = true } = {}) {
  const wrapped = (args) => {
    if (args[0] === "api" && /\/actions\/jobs\/\d+\/logs$/.test(args.at(-1))) {
      const flag = args.includes("--allow-escape-sequences");
      if (flag && !knowsFlag) throw new Error("unknown flag: --allow-escape-sequences");
      const body = gh(args.filter((a) => a !== "--allow-escape-sequences"));
      if (knowsFlag && !flag && body.includes(ESC)) throw new Error("the response contains terminal escape sequences");
      return body;
    }
    return gh(args);
  };
  wrapped.writes = gh.writes;
  return wrapped;
}
const shotsRepo = (logBody, jobs = [{ ...job(9, "demo-stack (shots screens-1)"), html_url: "https://github.com/o/r/actions/runs/77/job/9" }]) =>
  fakeGh({
    "repos/o/r/actions/runs/77/jobs": { jobs },
    "repos/o/r/actions/jobs/9/logs": logBody,
    "repos/o/r/actions/workflows/demo-stack.yml/runs": { workflow_runs: [] },
    "repos/o/r/issues": [],
  });

test("a log holding escape sequences is read with the runners' gh, and the issue carries none of them", () => {
  const gh = logsGh(shotsRepo(COLOURED));
  assert.deepEqual(run({ gh, env }), [{ name: "settings", filed: 100 }]);
  const body = arg(created(gh)[0], "--body");
  assert.match(body, /FAIL settings: timeout\n {2}at page\.goto/);
  assert.ok(!body.includes(ESC), "no escape sequence reaches the issue");
});

test("a gh that lacks --allow-escape-sequences still reads the log", () => {
  const gh = logsGh(shotsRepo(COLOURED), { knowsFlag: false });
  assert.deepEqual(run({ gh, env }), [{ name: "settings", filed: 100 }]);
  assert.match(arg(created(gh)[0], "--body"), /FAIL settings: timeout/);
});

test("a log gh refuses still files the issue, under the job's name, with its link and that the log could not be read", () => {
  const base = shotsRepo("unused");
  const gh = (args) => {
    if (/\/actions\/jobs\/9\/logs$/.test(args.at(-1))) throw new Error("Command failed: gh api …/logs");
    return base(args);
  };
  gh.writes = base.writes;
  assert.deepEqual(run({ gh, env }), [{ name: "demo-stack (shots screens-1)", filed: 100 }]);
  const [issue] = created(gh);
  assert.equal(arg(issue, "--title"), "regression: demo-stack (shots screens-1)");
  const body = arg(issue, "--body");
  assert.match(body, /\[demo-stack \(shots screens-1\)\]\(https:\/\/github\.com\/o\/r\/actions\/runs\/77\/job\/9\)/);
  assert.match(body, /log could not be read/);
  assert.doesNotMatch(body, /```\n*```/, "no empty code block for a log that was not read");
});

test("a refused log of a job without html_url links the job under the run", () => {
  const base = shotsRepo("unused", [job(9, "upgrade")]);
  const gh = (args) => {
    if (/\/logs$/.test(args.at(-1))) throw new Error("Command failed");
    return base(args);
  };
  gh.writes = base.writes;
  run({ gh, env: { ...env, PER: "job", PREFIX: "weekly: " } });
  const body = arg(created(gh)[0], "--body");
  assert.match(body, /\[upgrade\]\(https:\/\/github\.com\/o\/r\/actions\/runs\/77\/job\/9\)/);
  assert.match(body, /<!-- lanstage-regression: weekly: upgrade -->/);
});

test("a dry run reads the run but writes nothing, and prints the issue it would file", () => {
  const gh = repo();
  const printed = [];
  const got = run({ gh: dryRun(gh, (line) => printed.push(line)), env });
  assert.equal(got.length, 2);
  assert.deepEqual(gh.writes, [], "no label, issue or comment is made");
  const out = printed.join("\n");
  assert.match(out, /would file: regression: PUT settings with the current version saves\n/);
  assert.match(out, /\{"error":"internal"\}/, "with its body");
  assert.match(out, /<!-- lanstage-regression: the push channel's latency -->/);
});
