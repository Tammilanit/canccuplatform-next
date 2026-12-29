// The self-test of the screenshot scripts' shots (scripts/demo-stack-plan.mjs --self-test, which
// runs it after demo-stack-plan-test.mjs): each shard takes its groups' shots, and the screens take
// the shots a run chose (#835, docs/ci.md#tiers): a package's affected views at 1920×1080 in one
// theme, the nightly run every theme in two shards, the book portrait and 4K too.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { GROUPS, SHARDS, needsOf } from "./demo-screenshots-groups.mjs";
import { bookOnly } from "./demo-screenshots-shot.mjs";
import { PVB_VIEWS } from "../modules/screen/test/stack/pvb-shots.mjs";

const BIG = /3840|2160x|x1920|-4k|portrait/;
// #918's Done when: the Dashboard look's zone shots at 2K and 4K are the one exception.
const big = (n) => BIG.test(n) && !/^theming-look-.*-dashboard-zone-/.test(n);

export function shotChecks({ check, plan, summary, forGroups, groupsAt }) {
  const shots = (script, ...args) =>
    execFileSync(
      "node",
      [new URL(script, import.meta.url).pathname, "--dry-run", ...args],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    )
      .split("\n")
      .filter((l) => /^ {2}\S+\.png /.test(l))
      .map((l) => l.trim().split(/\s+/)[0]);
  for (const script of [
    "demo-screenshots.mjs",
    "demo-screenshots-front.mjs",
    "demo-screenshots-dev-seed.mjs",
    "demo-screenshots-games.mjs",
    "demo-screenshots-games-crew.mjs",
    "demo-screenshots-health.mjs",
    "demo-screenshots-control.mjs",
  ]) {
    check(
      `the shards of ${script} take every shot of the full run, each once`,
      () => {
        const all = shots(script);
        const sharded = SHARDS.flatMap(({ groups }) =>
          shots(script, "--groups", groups.join(",")),
        );
        assert.ok(all.length > 0);
        assert.deepEqual([...sharded].sort(), [...all].sort());
      },
    );
    check(`${script} refuses a group it does not know`, () =>
      assert.throws(
        () => shots(script, "--groups", "agenda,nope"),
        /unknown group nope/,
      ),
    );
  }
  check(
    "only the dev-seed shard runs the dev seed's pass, and a seed change runs it",
    () => {
      assert.ok(
        shots("demo-screenshots-dev-seed.mjs", "--groups", "dev-seed").length >
          0,
      );
      assert.deepEqual(
        shots("demo-screenshots-dev-seed.mjs", "--groups", "agenda,pizza"),
        [],
      );
      assert.deepEqual(
        shots("demo-screenshots.mjs", "--groups", "dev-seed"),
        [],
      );
      assert.deepEqual(needsOf("modules/pizza/src/dev-seed.ts"), [
        "pizza",
        "dev-seed",
      ]);
      assert.deepEqual(needsOf("modules/pizza/src/menus.ts"), ["pizza"]);
    },
  );
  // The weekly run takes every group on one stack: its first pass changes the demo event, which
  // the seeds refuse as made by hand, so the run of show stayed empty there (#751).
  const seeds = (...args) =>
    execFileSync(
      new URL("demo-screenshots", import.meta.url).pathname,
      ["--dry-run", ...args],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    )
      .split("\n")
      .filter((l) => /^ {2}(admin|agenda|pizza|moments) /.test(l))
      .map((l) => l.trim());
  check(
    "the dev seeds reset the demo event only after a pass on the same stack changed it",
    () => {
      const alone = seeds("--groups", "dev-seed");
      assert.equal(alone.length, 4, alone.join("\n"));
      assert.ok(alone.every((l) => !l.endsWith("--force")), alone.join("\n"));
      const after = seeds();
      assert.equal(after.length, 4, after.join("\n"));
      assert.ok(after.every((l) => l.endsWith("--force")), after.join("\n"));
      assert.deepEqual(seeds("--groups", "agenda"), []);
    },
  );
  check("one group takes only its own shots", () => {
    const agenda = shots("demo-screenshots.mjs", "--groups", "agenda");
    assert.ok(
      agenda.includes("agenda-wide.png") &&
        agenda.includes("error-not-found.png"),
    );
    assert.ok(
      !agenda.some((n) => /^(settings|studio|screen-|theming-)/.test(n)),
      agenda.join(" "),
    );
  });
  const pr = (...paths) => plan({ event: "pull_request", paths });
  /** The shots a shard of `out` would take: its groups and its choice, from the dry run. */
  const taken = (shard) =>
    shots("demo-screenshots.mjs", "--groups", shard.groups, ...shard.select.split(" ").filter(Boolean));
  const screensOf = (out) => out.shards.filter((s) => s.shard.startsWith("screens"));
  const listed = (out) => screensOf(out).flatMap(taken).map((n) => n.replace(/\.png$/, ""));

  check("a widget's change runs only that widget's shots, at 1920×1080 in one theme", () => {
    const out = pr("modules/screen/player/src/claims.css");
    // The layout guard checks the player beside it (#1007), and the fit sweep (#1088).
    assert.deepEqual(out.shards.map((s) => s.shard), ["screens", "guard", "fit"]);
    assert.match(out.select, /^--themes default --shots /);
    const names = listed(out);
    assert.ok(names.length > 0);
    // The emergency's claim is also drawn in the themes that ground every box (#1333, WIDE_VIEWS).
    for (const n of names)
      assert.match(n, /^theming-default-screen-(?:dashboard-)?claim-[a-z-]+-1920x1080$|^theming-(esports|level-up|terminal)-screen-claim-hero-emergency-1920x1080$/);
    assert.deepEqual(names, /--shots (\S+)/.exec(out.select)[1].split(","));
  });
  check("a theme's own files run every view in that theme only; the theming module one theme", () => {
    const terminal = pr("events/demo/themes/terminal/css/base.css");
    assert.equal(terminal.select, "--themes terminal");
    const names = listed(terminal);
    assert.ok(names.includes("theming-terminal-screen-dashboard-1920x1080"), names.join(" "));
    assert.ok(names.every((n) => n.startsWith("theming-terminal-screen-")), names.join(" "));
    assert.equal(pr("modules/theming/src/css.ts").select, "--themes default");
  });
  check("a theme's files beside a widget's keep the default theme for the widget's views", () => {
    const out = pr("events/demo/themes/terminal/css/base.css", "modules/screen/player/src/claims.css");
    assert.match(out.select, /--themes (default,terminal|terminal,default)/);
    assert.ok(listed(out).some((n) => /^theming-default-screen-claim-/.test(n)));
  });
  check("a select never ends with an option that has no value", () => {
    const outs = [
      pr("modules/screen/src/entrance.ts"),
      pr("modules/screen/src/entrance.ts", "modules/agenda/src/index.ts"),
    ];
    for (const out of outs)
      for (const s of out.shards) assert.doesNotMatch(s.select, /--(shots|themes|part)\s*$/, s.select);
  });
  check("frame strips run only for motion or transitions", () => {
    const plain = listed(pr("modules/screen/player/src/player.ts"));
    assert.ok(plain.length > 20);
    assert.ok(!plain.some((n) => /-f\d+$|stage-surge/.test(n)), plain.join(" "));
    const motion = pr("modules/screen/player/src/motion.css");
    assert.match(motion.select, /--strips/);
    assert.ok(listed(motion).some((n) => /motion-.*-f4$/.test(n)));
    for (const path of ["modules/screen/player/src/stage.css", "modules/screen/player/src/director.ts"])
      assert.match(pr(path).select, /--strips/, path);
  });
  check("a file named for views drawn only as strips takes their strips", () => {
    const out = pr("modules/screen/test/hype.test.ts");
    assert.match(out.select, /--strips/);
    assert.ok(listed(out).some((n) => /-screen-living-hype-.*-f\d+$/.test(n)), out.why.join("\n"));
    assert.match(out.why.join("\n"), /hype\.test\.ts: .*drawn only as strips/);
  });
  check("a motion-named file that draws no screen adds no strips", () => {
    const out = pr("modules/admin/src/lanstage_admin/stage.py", "modules/screen/player/src/claims.css");
    assert.doesNotMatch(out.select, /--strips/);
    assert.doesNotMatch(out.why.join("\n"), /motion or transitions/);
  });
  // The lead's plan-vs-build shots are drawn only in Synthwave (#1088): a PR still takes those
  // of the views its files affect, as it takes WIDE_VIEWS, so the lead sees them on the PR.
  check("a change to a plan-vs-build view takes its pvb shot in Synthwave", () => {
    const pvb = (out) => listed(out).filter((n) => /^theming-synthwave-screen-pvb-/.test(n));
    // The header's chips are also one of WIDE_VIEWS at 2560 × 1440 (#1107).
    assert.deepEqual(pvb(pr("modules/screen/player/src/header-chips.ts")), ["theming-synthwave-screen-pvb-header-chips-1920x1080", "theming-synthwave-screen-pvb-header-chips-2560x1440"]); // prettier-ignore
    assert.ok(pvb(pr("modules/screen/player/src/fit-cascade.ts")).includes("theming-synthwave-screen-pvb-r2-01-rules-b-fit-cascade-12-1920x1080")); // prettier-ignore
    // A file that names no view draws on every one, these too.
    assert.equal(pvb(pr("modules/screen/player/src/widget.ts")).length, PVB_VIEWS.length);
    assert.deepEqual(pvb(pr("modules/screen/player/src/claims.css")), []);
  });
  // The header with and without a chip at 2560 × 1440 in every theme (#1107, WIDE_VIEWS): a PR
  // that changes either view takes them all, beside its 1920 shots.
  check("a change to the header's views takes them at 2560 × 1440 in every theme, and 1920 too", () => {
    const themes = ["terminal", "level-up", "esports", "arcade", "synthwave", "cozy-lan", "daylight", "default"]; // prettier-ignore
    const wide = (out, view) => listed(out).filter((n) => n.endsWith(`-screen-${view}-2560x1440`)).sort(); // prettier-ignore
    const every = (view) => themes.map((t) => `theming-${t}-screen-${view}-2560x1440`).sort();
    // The header with chips due is one of every theme's views at 1920 × 1080 too.
    const nightly = shots("demo-screenshots.mjs", "--groups", "screens");
    for (const t of themes) assert.ok(nightly.includes(`theming-${t}-screen-header-chips-dashboard-1920x1080.png`), t); // prettier-ignore
    assert.deepEqual(wide(pr("modules/screen/player/src/header-chips.ts"), "header-chips-dashboard"), every("header-chips-dashboard")); // prettier-ignore
    assert.deepEqual(wide(pr("modules/screen/player/src/hero.css"), "pulse-chart-hero"), every("pulse-chart-hero")); // prettier-ignore
  });
  check("portrait and 4K never run on a PR or the merge queue", () => {
    for (const event of ["pull_request", "merge_group"]) {
      const out = plan({ event, paths: ["packages/ui/ui.css"] });
      assert.doesNotMatch(out.select, /--book/);
      const names = out.shards
        .filter((s) => /screens|pages/.test(s.shard))
        .flatMap(taken);
      assert.ok(names.length > 100, event);
      assert.deepEqual(names.filter(big), [], event);
    }
  });
  check("views drawn only in portrait leave the screens out of a package's run", () => {
    const out = pr("modules/screen/player/src/entrance.css");
    // The layout guard still checks the player, portrait too (#1007), and the fit sweep (#1088).
    assert.deepEqual(out.shards.map((s) => s.shard), ["guard", "fit"]);
    assert.match(out.why.join("\n"), /portrait or at 4K/);
  });
  check("nightly: every theme at 1920×1080 with the strips, the screens in two even shards", () => {
    const out = plan({ event: "schedule", paths: [] });
    assert.equal(out.run, "full");
    const parts = screensOf(out);
    assert.deepEqual(parts.map((s) => s.select), ["--strips --part 1/2", "--strips --part 2/2"]);
    const [a, b] = parts.map(taken);
    const all = shots("demo-screenshots.mjs", "--groups", "screens", "--strips");
    assert.deepEqual([...a, ...b], all, "in order, each once");
    assert.ok(Math.min(a.length, b.length) > all.length * 0.4, `${a.length} and ${b.length}`);
    for (const theme of ["terminal", "level-up", "default"])
      assert.ok(all.includes(`theming-${theme}-screen-pulse-1920x1080.png`), theme);
    assert.ok(all.some((n) => /-f\d+\.png$/.test(n)));
    assert.deepEqual(all.filter(big), []);
  });
  check("the book, by hand only: every theme, portrait, one 4K shot per layout, the pages' 4K", () => {
    const out = plan({ event: "workflow_dispatch", paths: [], book: true });
    assert.equal(out.run, "book");
    const names = screensOf(out).flatMap(taken);
    assert.ok(names.includes("theming-terminal-screen-pulse-1080x1920.png"));
    const big = new Set(
      names.filter((n) => /3840|2160x/.test(n)).map((n) => n.replace(/^theming-default-screen-|-\d+x\d+\.png$/g, "")),
    );
    assert.deepEqual([...big].sort(), ["ambient", "busy", "dashboard", "hero", "identify", "offline", "pulse", "quiet", "split", "test-pattern"]);
    assert.ok(taken(out.shards.find((s) => s.shard === "studio")).includes("moments-screen-spotlight-4k.png"));
    assert.throws(() => plan({ event: "schedule", paths: [], book: true }), /manual/);
  });
  check("a window only the book takes: a screen at 4K or in portrait, never a phone", () => {
    assert.equal(bookOnly({ width: 390, height: 844 }), false);
    assert.equal(bookOnly({ width: 1920, height: 1080 }), false);
    assert.equal(bookOnly({ width: 3840, height: 2160 }), true);
    assert.equal(bookOnly({ width: 1080, height: 1920 }), true);
  });
  // #967: a venue screen is 16:9, landscape or portrait; the dev seed's took the main zone at 16:10.
  check("every shot of the screen render, in every script and the book, is 16:9", () => {
    const lines = [
      ["demo-screenshots.mjs", "--book"],
      ["demo-screenshots-front.mjs"],
      ["demo-screenshots-dev-seed.mjs"],
      ["demo-screenshots-games.mjs"],
      ["demo-screenshots-games-crew.mjs"],
      ["demo-screenshots-health.mjs"],
      ["demo-screenshots-control.mjs"],
    ].flatMap(([script, ...args]) =>
      execFileSync("node", [new URL(script, import.meta.url).pathname, "--dry-run", ...args], {
        encoding: "utf8",
      })
        .split("\n")
        .filter((l) => /^ {2}\S+\.png +http:\/\/[^/\s]+\/screen\//.test(l)),
    );
    assert.ok(lines.length > 100, `${lines.length} screen shots`);
    // The size stands in brackets after the URL, or in a paired screen's name.
    const off = lines.filter((l) => {
      const [, w, h] = /\((\d+)×(\d+)/.exec(l) ?? /-(\d+)x(\d+)[-.]/.exec(l) ?? [];
      return !w || 16 * Math.min(w, h) !== 9 * Math.max(w, h);
    });
    assert.deepEqual(off.map((l) => l.trim()), []);
  });
  // The weekly run's base side runs the newest step tag's scripts, which refuse a group added
  // since (#838): it takes the groups the tag knows and names the rest as new.
  check("a step tag's run takes only the groups its scripts know, and names the new ones", () => {
    const out = pr("modules/bot/src/bind.ts", "modules/agenda/x.py");
    assert.equal(out.groups, "agenda,bot");
    const old = GROUPS.filter((g) => g !== "bot");
    const base = forGroups(out, old, "step-5");
    assert.equal(base.groups, "agenda");
    assert.deepEqual(base.shards, [{ shard: "pages", groups: "agenda", select: "" }]);
    assert.match(summary("pull_request", base), /- new since step-5: bot\b/);
    const none = forGroups(pr("modules/bot/src/bind.ts"), old, "step-5");
    assert.equal(none.groups, "");
    assert.deepEqual(none.shards, []);
    assert.deepEqual(forGroups(out, GROUPS, "step-6"), out);
  });
  // The guard's two shards (#1093): each takes half the themes, every check once between them.
  check("the layout guard's parts take every theme's checks, each once", () => {
    const guard = (...args) =>
      execFileSync("node", [new URL("demo-screenshots.mjs", import.meta.url).pathname, "--dry-run", "--groups", "guard", ...args], { encoding: "utf8" })
        .split("\n")
        .filter((l) => l.startsWith("  guard "));
    const all = guard();
    const [one, two] = [guard("--part", "1/2"), guard("--part", "2/2")];
    const themes = (lines) => new Set(lines.map((l) => l.split(" ")[3]));
    assert.ok(one.length > 0 && two.length > 0);
    assert.deepEqual([...one, ...two].sort(), [...all].sort());
    assert.deepEqual([...themes(one)].filter((t) => themes(two).has(t)), []);
    // `--themes` narrows the guard as it does the screens, so a local run that adds the studios
    // does not publish (and leave behind) every other theme first.
    assert.deepEqual([...themes(guard("--themes", "daylight"))], ["daylight"]);
    assert.deepEqual([...themes(guard("--themes", "default,daylight", "--part", "2/2"))].sort(), [...themes(guard("--themes", "default,daylight"))].filter((t) => themes(two).has(t)).sort());
    // The nightly run's guard shards check every theme between them, each check once.
    const shards = plan({ event: "schedule", paths: [] }).shards.filter((s) => s.shard.startsWith("guard"));
    assert.deepEqual(shards.map((s) => s.shard), ["guard-1", "guard-2"]);
    const ci = shards.map((s) => guard(...s.select.split(" ").filter(Boolean)));
    assert.ok(ci.every((lines) => lines.length > 0), "a guard shard checks nothing");
    assert.deepEqual(ci.flat().sort(), [...all].sort());
    // A player PR's one guard shard checks its own themes, not the screens' one (#1531).
    const [prShard] = plan({ event: "pull_request", paths: ["modules/screen/player/src/announce.css"] }).shards.filter((s) => s.shard.startsWith("guard")); // prettier-ignore
    assert.equal(prShard.shard, "guard");
    assert.deepEqual([...themes(guard(...prShard.select.split(" ").filter(Boolean)))], ["synthwave", "default"]);
  }); // prettier-ignore
  // In a repo of its own: the file at the revision, not the working tree's (an edit a PR adding
  // a page makes, before its commit, AGENTS.md step 4).
  check("a revision's groups are the ones its own scripts list, whatever the working tree says", () => {
    const repo = mkdtempSync(join(tmpdir(), "groups-at-"));
    const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: repo, stdio: "ignore" }); // prettier-ignore
    const file = join(repo, "scripts", "demo-screenshots-groups.mjs");
    mkdirSync(dirname(file));
    writeFileSync(file, 'export const GROUPS = ["admin", "screens"];\n');
    git("init", "-q");
    git("add", ".");
    git("commit", "-q", "-m", "groups");
    writeFileSync(file, 'export const GROUPS = ["admin", "screens", "new-page"];\n');
    assert.deepEqual(groupsAt("HEAD", repo), ["admin", "screens"]);
  });
  check("the summary says what runs and why", () => {
    const text = summary("pull_request", pr("modules/screen/player/src/claims.css", "modules/agenda/x.py"));
    assert.match(text, /affected run \(pull_request\)/);
    assert.match(text, /claims\.css: the views named "claims"/);
    assert.match(text, /modules\/agenda\/x\.py: agenda/);
    assert.match(text, /default; 1920×1080 \(no portrait, no 4K\); without the frame strips; \d+ shots: [^\n]*theming-default-screen-claim-rail-1920x1080/);
  });
}
