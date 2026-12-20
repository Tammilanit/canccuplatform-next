// Flaky shots and guard checks in quarantine (AGENTS.md, Run and test): each is skipped, with its
// issue in the skip's line, until that issue closes; its entry goes with the fix. #1326 found no
// cause for it, so it is not waved through by a looser rule.
const QUARANTINED = new Map([["theming-default-screen-food-arrived-1920x1080", "#1348"]]);

/** The skip's line for the shot or check `name` in quarantine, or null when it runs. */
export const quarantined = (name) => {
  const issue = QUARANTINED.get(name);
  return issue ? `skip ${name}: quarantined as flaky until ${issue} closes` : null;
};
