// The organiser pages in each look (#1600): the Look page and Your account, and the control
// center (beside the plan's light-1280, light-390 and hc-390), Run of show, the Screen studio, Food
// orders and Settings at 390 and 1280 px in Dark, Light and High contrast. Each shot fails the
// organiser pages' contrast check (packages/ui's contrast-check.ts): 4.5:1 for text, 7:1 in high
// contrast, 3:1 for a control's edge. CI's session stub answers a look for its own cookies
// (deploy/compose.ci.yml: demo-light and demo-contrast hold demo-ci's rights); Dark is demo-ci's,
// who picked none, as the demo event's theme is dark. Each shot belongs to its page's group.
import { contrastProblems } from "../packages/ui/src/contrast-check.ts";
import { SESSION } from "../modules/screen/test/stack/client.mjs";
import { groupOf } from "./demo-screenshots-groups.mjs";
import { DESK, PHONE } from "./demo-screenshots-shot.mjs";

const LOOKS = [
  ["dark", SESSION, 4.5],
  ["light", "lanstage_session=demo-light", 4.5],
  ["contrast", "lanstage_session=demo-contrast", 7],
];
const PAGES = [
  ["control", "/admin/"],
  ["agenda", "/agenda/"],
  ["studio", "/admin/screen/live"],
  ["food", "/pizza/crew"],
  ["settings", "/admin/settings"],
  ["look", "/admin/account/look"],
];

/** [name, path, viewport, cookie, minimum text contrast]. */
export const SHELL_LOOK_SHOTS = [
  ...LOOKS.flatMap(([look, cookie, text]) =>
    PAGES.flatMap(([page, path]) => [
      [`look-${look}-${page}`, path, DESK, cookie, text],
      [`look-${look}-${page}-phone`, path, PHONE, cookie, text],
    ]),
  ),
  ["account-phone", "/admin/account", PHONE, SESSION, 4.5],
];

/** The dry run's lines, of the groups wanted. */
export const shellLooksListed = (at, want) =>
  SHELL_LOOK_SHOTS.filter(([, path]) => want(groupOf(path))).map(
    ([name, path, { width, height }]) => `  ${name}.png  ${at(path)}  (${width}×${height})`,
  );

/** The shots of the groups wanted, after every group's own (the orders and the run of show). */
export async function shellLookShots({ shot, want }) {
  for (const [name, path, viewport, cookie, text] of SHELL_LOOK_SHOTS) {
    if (!want(groupOf(path))) continue;
    await shot(name, path, viewport, cookie, {
      judge: async (page) => {
        const problems = await page.evaluate(contrastProblems, text);
        if (problems.length > 0)
          throw new Error(
            `${problems.length} contrast problems: ${problems.slice(0, 4).join("; ")}`,
          );
      },
    });
  }
}
