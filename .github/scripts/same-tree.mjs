// Whether a merge-queue entry is the very code its pull request's passing run checked (#1245,
// docs/ci.md#ci-tiers), so the entry's run of the same workflow can skip its jobs. Strict, since a
// wrong match merges untested code: the PR is no fork's, its head holds the entry's base (it
// merged main's tip, so its run diffed against that same base and planned the same scope), the
// entry's tree is the head's tree, and the newest pull_request run of this workflow on that head
// passed. Anything else, a failed API call among it, is the full run.
// A push to main asks the same of the queue (#1531, ci.yml only): the queue's entry commit lands on
// main as it is, so a passed merge_group run of the workflow on that very commit checked its tree,
// in the scope its pull request planned; anything else is the full run.
// Usage (the plan step of ci.yml and demo-stack.yml on merge_group, ci.yml's on push), with GH_TOKEN:
//   REPO=o/r WORKFLOW=ci.yml HEAD_REF=… HEAD_SHA=… BASE_SHA=… node same-tree.mjs
//   REPO=o/r WORKFLOW=ci.yml EVENT=push SHA=… node same-tree.mjs
//   prints `same=true|false` for $GITHUB_OUTPUT and logs the case (the trees, or the queue's run).
import { pathToFileURL } from "node:url";
import { get, list, realGh } from "./gh.mjs";

// The queue's branch for an entry: gh-readonly-queue/<base branch>/pr-<n>-<base sha>.
const QUEUE_REF = /^(?:refs\/heads\/)?gh-readonly-queue\/[^/]+\/pr-(\d+)-[0-9a-f]{40}$/;

function check(gh, { repo, workflow, headRef, headSha, baseSha }) {
  const pr = QUEUE_REF.exec(headRef ?? "")?.[1];
  if (!pr) return [false, `${headRef} is no queue entry's ref`];
  const { state, head } = get(gh, `repos/${repo}/pulls/${pr}`);
  if (state !== "open") return [false, `#${pr} is ${state}`];
  // A fork's pull_request run gets no secrets, so no-event-names skipped itself and still passed;
  // only the queue's run checks it (ci.yml). A deleted fork has no head.repo: a fork all the same.
  if (head.repo?.full_name !== repo) return [false, `#${pr} is a fork's PR: its run had no secrets`];
  const entryTree = get(gh, `repos/${repo}/git/commits/${headSha}`).tree.sha;
  const headTree = get(gh, `repos/${repo}/git/commits/${head.sha}`).tree.sha;
  const trees = `#${pr}, entry tree ${entryTree} (${headSha}), PR head ${head.sha} tree ${headTree}`;
  if (entryTree !== headTree) return [false, `${trees}: the trees differ`];
  // ahead or identical: the base is the head or one of its ancestors.
  const { status } = get(gh, `repos/${repo}/compare/${baseSha}...${head.sha}`);
  if (status !== "ahead" && status !== "identical")
    return [false, `${trees}: the head does not hold the entry's base ${baseSha} (${status})`];
  const runs = list(
    gh,
    `repos/${repo}/actions/workflows/${workflow}/runs?head_sha=${head.sha}&event=pull_request&per_page=100`,
    "workflow_runs",
  ).filter((r) => r.head_sha === head.sha);
  const newest = runs.sort((a, b) => b.id - a.id)[0];
  if (!newest) return [false, `${trees}: no pull_request run of ${workflow} on the head`];
  if (newest.status !== "completed" || newest.conclusion !== "success")
    return [false, `${trees}: ${workflow} run ${newest.id} on the head is ${newest.conclusion ?? newest.status}`];
  return [true, `${trees}: ${workflow} run ${newest.id} on the head passed`];
}

function queueCheck(gh, { repo, workflow, sha }) {
  const runs = list(
    gh,
    `repos/${repo}/actions/workflows/${workflow}/runs?head_sha=${sha}&event=merge_group&per_page=100`,
    "workflow_runs",
  ).filter((r) => r.head_sha === sha);
  const newest = runs.sort((a, b) => b.id - a.id)[0];
  if (!newest) return [false, `no merge_group run of ${workflow} on ${sha}: it did not come through the queue`];
  if (newest.status !== "completed" || newest.conclusion !== "success")
    return [false, `${workflow} merge_group run ${newest.id} on ${sha} is ${newest.conclusion ?? newest.status}`];
  return [true, `${workflow} merge_group run ${newest.id} on ${sha} passed this tree`];
}

const answer = (fn, gh, event) => {
  let same, why;
  try {
    [same, why] = fn(gh, event);
  } catch (err) {
    [same, why] = [false, `the check failed: ${String(err.message).split("\n")[0]}`];
  }
  return { same, why: `${same ? "same-tree" : "full run"}: ${why}` };
};

/** `{ same, why }` for a queue entry: `why` starts `same-tree:` or `full run:`. */
export const sameTree = (gh, event) => answer(check, gh, event);

/** `{ same, why }` for a push to main, from the queue's run on the pushed commit. */
export const queuePassed = (gh, push) => answer(queueCheck, gh, push);

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { REPO, WORKFLOW, EVENT, SHA, HEAD_REF, HEAD_SHA, BASE_SHA } = process.env;
  const push = EVENT === "push";
  if (!REPO || !WORKFLOW || (push ? !SHA : !HEAD_REF || !HEAD_SHA || !BASE_SHA)) {
    console.error(
      "usage: REPO= WORKFLOW= HEAD_REF= HEAD_SHA= BASE_SHA= node same-tree.mjs\n" +
        "       REPO= WORKFLOW= EVENT=push SHA= node same-tree.mjs",
    );
    process.exit(2);
  }
  const out = push
    ? queuePassed(realGh, { repo: REPO, workflow: WORKFLOW, sha: SHA })
    : sameTree(realGh, {
        repo: REPO,
        workflow: WORKFLOW,
        headRef: HEAD_REF,
        headSha: HEAD_SHA,
        baseSha: BASE_SHA,
      });
  console.error(out.why);
  console.log(`same=${out.same}`);
}
