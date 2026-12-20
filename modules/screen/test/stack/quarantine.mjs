// Flaky shots and guard checks in quarantine (AGENTS.md, Run and test): each is skipped, with its
// issue in the skip's line, until that issue closes; its entry goes with the fix. #1326 found no
// cause for it, so it is not waved through by a looser rule.
// Empty: #1348 and #1349 were fixed. An entry reads ["<shot or `guard <check>` name>", "#<issue>"].
const QUARANTINED = new Map();

/** The skip's line for the shot or check `name` in quarantine, or null when it runs. */
export const quarantined = (name, list = QUARANTINED) => {
  const issue = list.get(name);
  return issue ? `skip ${name}: quarantined as flaky until ${issue} closes` : null;
};
