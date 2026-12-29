// The screenshot groups and the path map of the demo stack's tiers (#461, docs/ci.md#tiers):
// which group each shot belongs to, which shard takes each group, and what a changed path needs.
// scripts/demo-stack-plan.mjs reads the map; scripts/demo-screenshots.mjs and its front pass take
// the shots of the groups they are given. A PR that adds a page under a new prefix, or a module
// with pages, adds it here (AGENTS.md, A package run).

/** One group per surface: the module serving the page, with screen's two kinds apart. */
export const GROUPS = [
  "admin",
  "agenda",
  "notify",
  "theming",
  "screens",
  "screen-studio",
  "moments",
  "pizza",
  // The tournament's crew page, My sessions and the champions (#127).
  "tournament",
  // The bot's pages: the Discord page (#765) and the bind's result on the sign-in host (#761).
  "bot",
  // The hub's Games pages (#1267), with Tournament's session links they share, and the organiser's
  // Games page (#1266).
  "games",
  // Not a surface: the dev server's demo content, seeded as setup/deploy does and then shot (#715).
  "dev-seed",
  // Not a surface: the layout guard's checks of every shipped theme, no shot (#1007).
  "guard",
  // Not a surface: the fit sweep, every list at every count in the guard's checks, no shot (#1088).
  "fit",
];

/** The groups a `--groups a,b` option names; a typo fails the run rather than skip its shots. */
export function pickGroups(list) {
  const picked = list.split(",").filter(Boolean);
  for (const g of picked)
    if (!GROUPS.includes(g)) throw new Error(`unknown group ${g}`);
  return new Set(picked);
}

// Longest prefix first: the Screen studio is served under /admin/.
const PAGE_GROUPS = [
  ["/admin/screen/", "screen-studio"],
  ["/admin/", "admin"],
  ["/agenda/", "agenda"],
  ["/notify/", "notify"],
  ["/theming/", "theming"],
  ["/moments/", "moments"],
  ["/pizza/", "pizza"],
  ["/tournament/", "tournament"],
  ["/games/", "games"],
  ["/screen/", "screens"],
  ["/api/bot/", "bot"],
  ["/bot/", "bot"],
];

/** The group of a shot, from the path of the page it opens. */
export function groupOf(path) {
  // The event's front door, the bare base address, is notify's (#750): no prefix, as "/" would
  // take every path.
  if (path === "/" || path.startsWith("/?")) return "notify";
  const hit = PAGE_GROUPS.find(([prefix]) => path.startsWith(prefix));
  if (!hit)
    throw new Error(
      `${path}: no screenshot group (scripts/demo-screenshots-groups.mjs)`,
    );
  return hit[1];
}

// Each shard runs on a stack of its own. The full run cuts the screens in two (demo-stack-plan.mjs,
// SCREEN_PARTS): their every theme ran 20–26 minutes in one shard (#835).
export const SHARDS = [
  {
    shard: "pages",
    groups: ["admin", "agenda", "notify", "theming", "bot"],
  },
  { shard: "screens", groups: ["screens"] },
  // Moments (about 6 minutes) beside the Screen studio (8–9), after it as in a run of every group:
  // with them the pages shard ran 19–22 minutes and hit the job's 25-minute limit (#1713).
  { shard: "studio", groups: ["screen-studio", "moments"] },
  // Food on a stack of its own: its open orders would start Moments' pizza stories on the screens
  // of the pages shard's shots.
  { shard: "food", groups: ["pizza"] },
  // The tournament's sessions send events the screens follow: kept from the other shards' shots.
  { shard: "tournament", groups: ["tournament"] },
  // The Games pages make Space Pilots surge, which reaches the screens: kept from the others.
  { shard: "games", groups: ["games"] },
  // The dev seed's run of show, order and story would change every other shard's pages.
  { shard: "dev-seed", groups: ["dev-seed"] },
  // Every shipped theme in three sizes, about 20 minutes: no other shard has room for it.
  { shard: "guard", groups: ["guard"] },
  // The fit sweep (#1088), about 115 checks: in the guard's shard it ran past 25 minutes.
  { shard: "fit", groups: ["fit"] },
];

// What a changed path needs, first match wins (a `*` also matches `/`): `docs` (no stack),
// `full` (every API test, the soak and every group; the screens still only the views the paths
// affect, demo-stack-shots.mjs), or the screenshot groups of a module (none: its API tests and
// the platform smoke only). A path no line matches is the full run, so a new kind of file is never
// skipped by mistake.
const MAP = [
  ["*.md", "docs"],
  ["docs/*", "docs"],
  ["contracts/*", "docs"],
  // Shared: every surface draws on these, and the scripts and the workflow are the check itself.
  ["packages/*", "full"],
  ["deploy/*", "full"],
  ["events/demo/*", "full"],
  ["modules/theming/*", "full"],
  ["modules/screen/test/stack/*", "full"],
  [".github/workflows/demo-stack.yml", "full"],
  [".github/actions/demo-stack-up/*", "full"],
  ["scripts/demo-*", "full"],
  ["scripts/screen-soak", "full"],
  // The local run of the same checks (#817): its own tests run in the ci-scripts job.
  ["scripts/shots-local*", "docs"],
  // The modules' dev seeds (#715): their own surfaces and the shard that runs them.
  ["modules/admin/src/lanstage_admin/dev_seed.py", ["admin", "dev-seed"]],
  ["modules/agenda/src/lanstage_agenda/dev_seed.py", ["agenda", "dev-seed"]],
  ["modules/pizza/src/dev-seed*", ["pizza", "dev-seed"]],
  ["modules/moments/src/dev-seed*", ["moments", "dev-seed"]],
  ["modules/screen/src/dev-seed*", ["screens", "dev-seed"]],
  ["modules/tenants/src/lanstage_tenants/dev_seed.py", ["admin", "dev-seed"]],
  ["modules/admin/*", ["admin"]],
  // People and the sign-in page's events come from tenants.
  ["modules/tenants/*", ["admin"]],
  ["modules/agenda/*", ["agenda"]],
  ["modules/notify/*", ["notify"]],
  ["modules/moments/*", ["moments"]],
  ["modules/pizza/*", ["pizza"]],
  ["modules/tournament/src/dev-seed*", ["tournament", "dev-seed"]],
  // Its session pages show the games catalogue's links and notes, shot with the Games pages.
  ["modules/tournament/*", ["tournament", "games"]],
  // The crew page shows the runs and presses their buttons.
  ["modules/matches/*", ["tournament"]],
  ["modules/screen-render/*", ["screens"]],
  // The player: the screens' own page, whose shots a file is named for (demo-stack-shots.mjs),
  // and its templates, which the layout guard checks in every theme (#1007). The Moments and
  // Theme studio pages that show it run nightly (#835).
  ["modules/screen/player/*", ["screens", "guard", "fit"]],
  ["modules/screen/*", ["screens", "screen-studio"]],
  ["modules/bot/*", ["bot"]],
  ["modules/games/*", ["games"]],
  ["modules/*", []],
];

// Contract files a module's image copies and reads at runtime (its Dockerfile): a change to one is
// a change to that module, not a doc.
const READ_AT_RUNTIME = new Map([
  ["contracts/profile.schema.json", "admin"],
  ["contracts/theme.schema.json", "theming"],
  ["contracts/flags.yaml", "tenants"],
]);
/** A changed path as a module's path when it is a contract file the module reads at runtime. */
export const asModule = (path) =>
  READ_AT_RUNTIME.has(path)
    ? `modules/${READ_AT_RUNTIME.get(path)}/${path}`
    : path;

/** The module a changed path of a module tier belongs to. */
export const moduleOf = (path) => asModule(path).split("/")[1];

// scripts/demo-stack-test has tests of admin, agenda, notify and screen only: tenants serves
// admin's People and sign-in, screen-render renders for screen.
const API_OF = { tenants: "admin", "screen-render": "screen" };

/** The module whose API tests (scripts/demo-stack-test --only) cover a module. */
export const apiOf = (module) => API_OF[module] ?? module;

const glob = (pattern) =>
  new RegExp(
    `^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`,
  );
const RULES = MAP.map(([pattern, needs]) => [glob(pattern), needs]);

/** `docs`, `full` or the screenshot groups a changed path needs. */
export function needsOf(path) {
  const own = asModule(path);
  return RULES.find(([re]) => re.test(own))?.[1] ?? "full";
}
