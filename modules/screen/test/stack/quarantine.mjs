// Flaky shots and guard checks in quarantine (AGENTS.md, Run and test): each is skipped, with its
// issue in the skip's line, until that issue closes; its entry goes with the fix. #1326 found no
// cause for these two, so neither is waved through by a looser rule.
const QUARANTINED = new Map([
  ["theming-default-screen-food-arrived-1920x1080", "#1348"],
  ["guard default 1920×1080 fit-pulse-90-turn2", "#1349"],
]);

/** The skip's line for the shot or check `name` in quarantine, or null when it runs. */
export const quarantined = (name) => {
  const issue = QUARANTINED.get(name);
  return issue ? `skip ${name}: quarantined as flaky until ${issue} closes` : null;
};
