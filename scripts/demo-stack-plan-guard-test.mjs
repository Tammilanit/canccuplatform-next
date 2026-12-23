// The self-test of the guard's and the fit sweep's themes (#1531, docs/ci.md#tiers), run by
// demo-stack-plan-test.mjs: a pull request and its queue entry check the default theme, Synthwave
// and the themes the change touches; a change to the guard, the fit sweep or theming, and the
// nightly run, check all eight, the guard then in two shards.
import { strict as assert } from "node:assert";

const GUARDED = /^(guard|fit)/;

export function guardChecks({ check, plan, summary }) {
  const guard = (paths, event = "pull_request") =>
    plan({ event, paths })
      .shards.filter((s) => GUARDED.test(s.shard))
      .map((s) => [s.shard, /--themes (\S+)/.exec(s.select)?.[1] ?? "every theme", /--part (\S+)/.exec(s.select)?.[1]]);

  check("a player change checks the default theme and Synthwave, the guard in one shard", () =>
    assert.deepEqual(guard(["modules/screen/player/src/templates.ts"]), [
      ["guard", "synthwave,default", undefined],
      ["fit", "synthwave,default", undefined],
    ]),
  );
  check("a change to one theme adds that theme", () => {
    assert.deepEqual(guard(["events/demo/themes/terminal/css/terminal.css"]), [
      ["guard", "terminal,synthwave,default", undefined],
      ["fit", "terminal,synthwave,default", undefined],
    ]);
    assert.deepEqual(guard(["events/demo/themes/synthwave/theme.json"])[0], ["guard", "synthwave,default", undefined]);
  });
  check("a change to theming, the guard or the fit sweep checks all eight, the guard in two", () => {
    for (const path of [
      "modules/theming/src/studio.ts",
      "contracts/theme.schema.json",
      "packages/ui/src/layout-guard.ts",
      "packages/ui/src/layout-guard-lines.ts",
      "modules/screen/test/stack/guard.mjs",
      "modules/screen/test/stack/guard-expected.mjs",
      "modules/screen/test/stack/fit-sweep.mjs",
      "modules/screen/test/stack/quarantine.mjs",
    ])
      assert.deepEqual(
        guard([path]),
        [
          ["guard-1", "every theme", "1/2"],
          ["guard-2", "every theme", "2/2"],
          ["fit", "every theme", undefined],
        ],
        path,
      );
  });
  check("a module with no screen runs no guard at all", () => {
    assert.deepEqual(guard(["modules/hello/src/main.ts"]), []);
    assert.deepEqual(guard(["modules/admin/src/lanstage_admin/app.py"]), []);
  });
  check("five themes or more cut the guard in two, each half with its themes", () =>
    assert.deepEqual(
      guard(["terminal", "level-up", "esports", "cozy-lan"].map((t) => `events/demo/themes/${t}/theme.json`)),
      [
        ["guard-1", "terminal,level-up,esports,synthwave,cozy-lan,default", "1/2"],
        ["guard-2", "terminal,level-up,esports,synthwave,cozy-lan,default", "2/2"],
        ["fit", "terminal,level-up,esports,synthwave,cozy-lan,default", undefined],
      ],
    ),
  );
  check("a queue entry checks its pull request's themes", () => {
    const paths = ["events/demo/themes/daylight/css/daylight.css"];
    assert.deepEqual(guard(paths, "merge_group"), guard(paths));
  });
  check("the nightly run and a manual run check all eight", () => {
    for (const event of ["schedule", "workflow_dispatch"])
      assert.deepEqual(
        guard([], event),
        [
          ["guard-1", "every theme", "1/2"],
          ["guard-2", "every theme", "2/2"],
          ["fit", "every theme", undefined],
        ],
        event,
      );
  });
  check("the summary names the themes checked and the ones left to the nightly run", () => {
    const narrowed = summary("pull_request", plan({ event: "pull_request", paths: ["events/demo/themes/terminal/theme.json"] }));
    assert.match(narrowed, /Guard and fit sweep: terminal, synthwave, default\./);
    assert.match(narrowed, /Left to the nightly run: the guard and the fit sweep in level-up, esports, arcade, cozy-lan, daylight\./);
    const all = summary("schedule", plan({ event: "schedule", paths: [] }));
    assert.match(all, /Guard and fit sweep: every theme\./);
    assert.doesNotMatch(all, /Left to the nightly run/);
    assert.doesNotMatch(summary("pull_request", plan({ event: "pull_request", paths: ["modules/hello/x.ts"] })), /Guard/);
  }); // prettier-ignore
  check("the summary leaves nothing to the nightly run when a pull request touches every theme", () => {
    const paths = ["level-up", "esports", "arcade", "cozy-lan", "daylight", "terminal"].map((t) => `events/demo/themes/${t}/theme.json`);
    const every = summary("pull_request", plan({ event: "pull_request", paths }));
    assert.match(every, /Guard and fit sweep: /);
    assert.doesNotMatch(every, /Left to the nightly run/);
  }); // prettier-ignore
}
