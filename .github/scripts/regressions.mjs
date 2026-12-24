#!/usr/bin/env node
// Files what a scheduled run found (docs/ci.md#regressions, #575): one `regression` issue per
// failing test of the nightly demo stack, or per failing part of the weekly run, found again by
// its name on later runs, which comment on the open issue instead of filing another. A job cut
// at its `timeout-minutes` fails too (#1550): GitHub ends it `cancelled`, as it does one a person
// or a newer run cancels, and only the job's annotation names the limit.
// Usage: regressions.mjs   with GH_TOKEN and
//   REPO      owner/name          RUN_ID  the run to report      SHA  its commit
//   WORKFLOW  its file name, whose last green run (EVENT, default schedule) starts the commit list
//   PER       test (default: each `FAIL <name>` line of a failed job, the convention of
//             scripts/demo-stack-test and scripts/demo-screenshots) or job (each failed job)
//   PREFIX    put before every name (`weekly: `)      IGNORE  job names never reported, comma-separated
//   DRY_RUN   1: read the run, print what would be filed, write nothing (a run by hand)
import { pathToFileURL } from "node:url";
import { createIssue, ensureLabel, get, list, issueWith, markerOf, realGh } from "./gh.mjs";

const LABEL = "regression";
const FAILED = ["failure", "timed_out"];
const MAX_OUTPUT = 6000;
const TAIL_LINES = 40;
const AT_LIMIT = /exceeded the maximum execution time/;

const clean = (text) =>
  text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ""));

// A test's output is its FAIL line and what it printed until the next test's line. Its name stops
// before the first `: ` (the screenshot scripts print `FAIL <shot>: <url>: <error>`) or the
// ` (HTTP n)` of demo-stack-test, so the same test keeps its name however it failed.
function testsOf(lines) {
  const tests = [];
  for (const line of lines) {
    const fail = /^FAIL (.+?)(?:: .*| \(HTTP \d+\))?$/.exec(line);
    if (fail) tests.push({ name: fail[1], lines: [line] });
    else if (/^(ok|FAIL) /.test(line) || /^##\[/.test(line)) tests.push(null);
    else if (tests.at(-1)) tests.at(-1).lines.push(line);
  }
  return tests.filter(Boolean);
}

// A job whose log could not be read (`logs[id]` null) is one failure under the job's name, with
// no output: the issue then links the job instead (`unread`), so the failure is still filed. A job
// stopped at its limit (`job.limit`, the reason) is always one under its own name, linked
// (`stopped`), whatever FAIL lines it printed before: those are filed as well.
export function failuresOf(jobs, logs, { perTest, prefix = "", ignore = [] }) {
  const byName = new Map();
  const entry = (name) =>
    byName.get(name) ?? byName.set(name, { name, output: "", unread: [], stopped: [] }).get(name);
  const add = (name, job, output) => {
    const known = entry(name);
    known.output += `${known.output ? "\n\n" : ""}${job.name}:\n${output.trim()}`;
  };
  for (const job of jobs) {
    if ((!FAILED.includes(job.conclusion) && !job.limit) || ignore.includes(job.name)) continue;
    if (job.limit) entry(prefix + job.name).stopped.push(job);
    if (logs[job.id] === null) {
      entry(prefix + job.name).unread.push(job);
      continue;
    }
    const lines = clean(logs[job.id] ?? "");
    const tail = () => lines.filter((l) => l.trim()).slice(-TAIL_LINES).join("\n");
    const tests = perTest ? testsOf(lines) : [];
    if (tests.length) for (const t of tests) add(prefix + t.name, job, t.lines.join("\n"));
    if (!tests.length || job.limit) add(prefix + job.name, job, tail());
  }
  return [...byName.values()];
}

// Text from a log or a commit goes into an issue: a bare `@` would mention someone.
const unmention = (text) => text.replaceAll("@", "@​");

// Log text must also not end the code block it sits in.
const fenced = (text) => {
  const safe = unmention(text.replaceAll("```", "'''"));
  const cut = safe.length > MAX_OUTPUT ? `…\n${safe.slice(-MAX_OUTPUT)}` : safe;
  return ["```", cut, "```"].join("\n");
};

// The runners' `gh` refuses a body with terminal escape sequences, which a job's log holds
// (colours), unless passed a flag an older `gh` does not know (#1532): try with it, then without.
// A log neither reads is null, never a thrown error: the night's failures must still be filed.
function readLog(gh, path) {
  for (const flags of [["--allow-escape-sequences"], []]) {
    try {
      return gh(["api", ...flags, path]);
    } catch (err) {
      console.error(`reading ${path}${flags.length ? " with " + flags[0] : ""} failed: ${err.message}`);
    }
  }
  return null;
}

// Why a cancelled job was cancelled, from its check run's annotations: the reason when it hit its
// limit, else null (a person, a newer run). Annotations that cannot be read file the job all the
// same: a missed failure costs more than an issue the lead closes.
function limitOf(gh, repo, job) {
  if (job.conclusion === "timed_out") return "timed out";
  if (job.conclusion !== "cancelled") return null;
  let notes;
  try {
    notes = get(gh, `repos/${repo}/check-runs/${job.id}/annotations`);
  } catch (err) {
    console.error(`reading the annotations of job ${job.id} failed: ${err.message}`);
    return "unread";
  }
  return notes.find((n) => AT_LIMIT.test(n.message ?? ""))?.message ?? null;
}

// One page holding one run: `list()` would page through every green run there is.
function commitsSince({ gh, repo, workflow, event, sha }) {
  const green = get(gh, `repos/${repo}/actions/workflows/${workflow}/runs?status=success&event=${event}&per_page=1`).workflow_runs[0];
  if (!green) return `no green run of ${workflow} yet.`;
  if (green.head_sha === sha) return "none: the last green run was on this commit.";
  const since = green.head_sha.slice(0, 7);
  let commits;
  try {
    ({ commits } = get(gh, `repos/${repo}/compare/${green.head_sha}...${sha}`));
  } catch (err) {
    // A rewritten history (404) or the rate limit must not keep the night's failures unfiled.
    console.error(`compare ${since}...${sha.slice(0, 7)} failed: ${err.message}`);
    return `unknown: comparing with the last green run (${since}) failed.`;
  }
  return [
    `since the last green run (${since}):`,
    ...commits.map((c) => `- ${c.sha.slice(0, 7)} ${unmention(c.commit.message.split("\n")[0])}`),
  ].join("\n");
}

// `gh` that reads but never writes: each write (a label, an issue, a comment) is printed instead.
export function dryRun(gh, print = console.log) {
  const valueOf = (args, flag) => args[args.indexOf(flag) + 1];
  return (args) => {
    if (args[0] === "api" && !args.includes("-X")) return gh(args);
    if (args[0] === "issue" && args[1] === "create") {
      print(`--- would file: ${valueOf(args, "--title")}\n${valueOf(args, "--body")}\n`);
      return "https://github.com/dry-run/issues/0\n";
    }
    if (args[0] === "issue" && args[1] === "comment") print(`--- would comment on #${args[2]}:\n${valueOf(args, "--body")}\n`);
    else print(`--- would run: gh ${args.slice(0, 3).join(" ")}`);
    return "{}";
  };
}

export function run({ gh, env }) {
  const { REPO: repo, RUN_ID: runId, SHA: sha, WORKFLOW: workflow } = env;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? "") || !/^\d+$/.test(runId ?? "") || !/^[0-9a-f]{40}$/.test(sha ?? "") || !workflow) {
    throw new Error("REPO, RUN_ID, SHA and WORKFLOW are needed");
  }
  const ignore = (env.IGNORE ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const jobs = list(gh, `repos/${repo}/actions/runs/${runId}/jobs?per_page=100`, "jobs")
    .filter((j) => !ignore.includes(j.name))
    .map((j) => ({ ...j, limit: limitOf(gh, repo, j) }));
  const failedJobs = jobs.filter((j) => FAILED.includes(j.conclusion) || j.limit);
  const logs = Object.fromEntries(failedJobs.map((j) => [j.id, readLog(gh, `repos/${repo}/actions/jobs/${j.id}/logs`)]));
  const failures = failuresOf(failedJobs, logs, { perTest: env.PER !== "job", prefix: env.PREFIX ?? "", ignore });
  if (!failures.length) return [];

  const runUrl = `https://github.com/${repo}/actions/runs/${runId}`;
  const commits = commitsSince({ gh, repo, workflow, event: env.EVENT || "schedule", sha });
  const jobUrl = (j) => j.html_url ?? `${runUrl}/job/${j.id}`;
  const report = (f) =>
    [
      `Failed in [the ${workflow} run](${runUrl}) on ${sha.slice(0, 7)}:`,
      "",
      ...f.stopped.map((j) =>
        j.limit === "unread"
          ? `- [${j.name}](${jobUrl(j)}): cancelled, and its annotations, which say why, could not be read.`
          : `- [${j.name}](${jobUrl(j)}): stopped at its time limit (${j.limit}).`,
      ),
      ...f.unread.map((j) => `- [${j.name}](${jobUrl(j)}): its log could not be read; open the job for its output.`),
      ...(f.output ? [fenced(f.output)] : []),
      "",
      `Commits ${commits}`,
    ].join("\n");
  ensureLabel(gh, repo, LABEL, "d93f0b", "A scheduled run found it failing; the lead triages it");
  return failures.map((f) => {
    const marker = markerOf(LABEL, f.name);
    const open = issueWith(gh, repo, LABEL, marker);
    if (open) {
      gh(["issue", "comment", String(open.number), "--repo", repo, "--body", `Still failing.\n\n${report(f)}`]);
      return { name: f.name, commented: open.number };
    }
    const body = [
      report(f),
      "",
      "Find the change that broke it in the commits above, fix it with the test that would have caught it, or report",
      "why not (AGENTS.md, Run and test). The same failure on a later run comments here instead of filing again.",
      "",
      marker,
    ].join("\n");
    return { name: f.name, filed: createIssue(gh, repo, { title: `regression: ${f.name}`.slice(0, 240), body, label: LABEL }) };
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const gh = process.env.DRY_RUN === "1" ? dryRun(realGh) : realGh;
  for (const r of run({ gh, env: process.env })) console.log(JSON.stringify(r));
}
