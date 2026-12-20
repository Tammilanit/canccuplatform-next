// The runs of scripts/shots-local.sh on a stack (#817, #825), with fakes for docker, the platform
// smoke and the shots pass: which stack a run takes, reuses or refuses, what reaches Compose, and
// how a failed shard is reported. Imported by shots-local.test.mjs, which CI runs.
import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PROJECT = "lanstage-shots-t";

/**
 * A repo root of links to this one, whose docker, platform smoke and shots pass are fakes that log
 * their calls: `up` names the projects with containers, `volumes` those with volumes, `failing` the
 * groups whose shots fail, and `user` the login `id -un` answers.
 */
function fakeRoot({ up = [], volumes = [], failing = [], user = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), "shots-stack-"));
  for (const d of ["modules", "deploy", "events"]) symlinkSync(join(ROOT, d), join(root, d));
  mkdirSync(join(root, "scripts"));
  for (const f of readdirSync(join(ROOT, "scripts")))
    symlinkSync(join(ROOT, "scripts", f), join(root, "scripts", f));
  mkdirSync(join(root, "bin"));
  const log = join(root, "calls.log");
  const fake = (path, body) => {
    if (existsSync(path)) unlinkSync(path);
    writeFileSync(path, `#!/bin/sh\n${body}`, { mode: 0o755 });
  };
  fake(
    join(root, "bin", "docker"),
    `echo "docker $* [domain=\${LANSTAGE_PLATFORM_DOMAIN-unset}]" >> ${log}
project=$(echo "$*" | sed -n 's/.*com\\.docker\\.compose\\.project=\\([^ ]*\\).*/\\1/p')
case "$*" in
  "ps -aq"*) case " ${up.join(" ")} " in *" $project "*) echo c1 ;; esac ;;
  "volume ls"*) case " ${volumes.join(" ")} " in *" $project "*) echo v1 ;; esac ;;
  *" port caddy 80") echo 127.0.0.1:4242 ;;
esac
exit 0
`,
  );
  if (user) fake(join(root, "bin", "id"), `[ "$1" = -un ] && { echo ${user}; exit 0; }\nexec /usr/bin/id "$@"\n`);
  fake(join(root, "scripts", "demo-stack-test"), `echo "smoke $*" >> ${log}\n`);
  // Takes every shot it is handed, unless one of its groups is failing.
  fake(
    join(root, "scripts", "demo-screenshots"),
    `echo "shots $* [force=\${LANSTAGE_DEMO_SEED_FORCE-unset}]" >> ${log}
groups= shots=
while [ $# -gt 0 ]; do case "$1" in --groups) groups=$2 ;; --shots) shots=$2 ;; esac; shift; done
for g in ${failing.join(" ")}; do case ",$groups," in *",$g,"*) echo "FAIL $g-view: broken"; exit 1 ;; esac; done
for n in $(echo "$shots" | tr , ' '); do echo "ok   $n.png"; done
`,
  );
  const run = (args, env = {}) =>
    spawnSync(join(root, "scripts", "shots-local.sh"), args, {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: `${join(root, "bin")}:${process.env.PATH}`, LANSTAGE_SHOTS_PROJECT: PROJECT, COMPOSE_PROJECT_NAME: "", ...env },
    });
  const keep = (project = PROJECT) => {
    mkdirSync(join(root, "shots-local"), { recursive: true });
    writeFileSync(join(root, "shots-local", "kept"), `${project}\n`);
  };
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
  return { root, run, keep, calls };
}

const SHOT = "theming-default-screen-pulse-1920x1080";

test("a stack --keep left is reused; one it did not leave is refused; none is started fresh", () => {
  let f = fakeRoot({ up: [PROJECT] });
  f.keep();
  let run = f.run(["--dry-run", "--shots", SHOT]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /the stack: lanstage-shots-t, kept by an earlier --keep: reused/);
  f = fakeRoot({ up: [PROJECT] });
  run = f.run(["--dry-run", "--shots", SHOT]);
  assert.equal(run.status, 2);
  assert.match(run.stderr, /lanstage-shots-t already has containers or volumes shots-local did not keep/);
  for (const kept of [false, true]) {
    f = fakeRoot();
    if (kept) f.keep(); // a mark whose stack is gone
    run = f.run(["--dry-run", "--shots", SHOT]);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /the stack: lanstage-shots-t, fresh: built, started, the platform smoke/);
  }
});

test("--down removes only the stack --keep left", () => {
  let f = fakeRoot({ up: [PROJECT] });
  f.keep();
  let run = f.run(["--down"]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(f.calls(), /compose --env-file \/dev\/null -p lanstage-shots-t .* down -v/);
  assert.ok(!existsSync(join(f.root, "shots-local", "kept")), "the mark goes with the stack");
  for (const stack of [{ up: [PROJECT] }, { volumes: [PROJECT] }]) {
    f = fakeRoot(stack);
    run = f.run(["--down"]);
    assert.equal(run.status, 2, JSON.stringify(stack));
    assert.doesNotMatch(f.calls(), / down /);
  }
  f = fakeRoot();
  run = f.run(["--down"]);
  assert.equal(run.status, 0);
  assert.match(run.stdout, /no stack kept/);
  assert.doesNotMatch(f.calls(), / down /);
});

test("the per-shot mode refuses the host's project names too", () => {
  for (const args of [["--dry-run", "--shots", "admin-home"], ["--down"]]) {
    const run = spawnSync("scripts/shots-local.sh", args, {
      cwd: ROOT, encoding: "utf8", env: { ...process.env, LANSTAGE_SHOTS_PROJECT: "lanstage" },
    });
    assert.equal(run.status, 2);
    assert.match(run.stderr, /host's own stack/);
  }
});

test("a project's volumes alone are not the run's to remove: a stopped stack keeps its data", () => {
  for (const args of [["screen"], ["--shots", SHOT]]) {
    const f = fakeRoot({ volumes: [PROJECT] });
    const run = f.run(args);
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stderr, /containers or volumes/);
    assert.doesNotMatch(f.calls(), / down /);
  }
});

test("each failed shard is named on its module's line, and the run fails; a clean run passes", () => {
  let f = fakeRoot({ failing: ["screens", "screen-studio"] });
  let run = f.run(["screen"]);
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stdout, /^FAIL screen \(screens, screen-studio\): see shots-local\/screens\/log\.txt, shots-local\/studio\/log\.txt$/m);
  f = fakeRoot({ failing: ["screen-studio"] });
  run = f.run(["screen", "moments"]);
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stdout, /^FAIL screen \(screens, screen-studio\): see shots-local\/studio\/log\.txt$/m);
  assert.match(run.stdout, /^ok {3}moments \(moments\)$/m);
  f = fakeRoot();
  run = f.run(["screen"]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^ok {3}screen \(screens, screen-studio\)$/m);
  // Caddy on a loopback port of its own; the smoke and the shots find it; the stack goes at the end.
  assert.match(readFileSync(join(f.root, "shots-local", "compose.local.yml"), "utf8"), /target: 80, host_ip: 127\.0\.0\.1/);
  assert.match(f.calls(), /^smoke --only {2}http:\/\/127\.0\.0\.1:4242$/m);
  assert.match(f.calls(), /^shots --groups screens --check http:\/\/127\.0\.0\.1 shots-local\/screens /m);
  assert.match(f.calls().trim().split("\n").at(-1), /-p lanstage-shots-t .* down -v --remove-orphans/);
});

test("the shell's LANSTAGE_ variables never reach the stack, as CI has none", () => {
  const f = fakeRoot();
  const run = f.run(["screen"], { LANSTAGE_PLATFORM_DOMAIN: "host.example", POSTGRES_PASSWORD: "x" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(f.calls(), /compose .* up -d --wait \[domain=unset\]/);
  assert.doesNotMatch(f.calls(), /host\.example/);
});

test("a fresh run leaves shots-local/ alone while another project's kept stack is up", () => {
  let f = fakeRoot({ up: ["lanstage-shots-other"] });
  f.keep("lanstage-shots-other");
  for (const args of [["screen"], ["--shots", SHOT]]) {
    const run = f.run(args);
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stderr, /holds lanstage-shots-other, which --keep left up/);
    assert.equal(readFileSync(join(f.root, "shots-local", "kept"), "utf8"), "lanstage-shots-other\n");
  }
  // Its stack gone, the mark is stale: the run starts afresh.
  f = fakeRoot();
  f.keep("lanstage-shots-other");
  const run = f.run(["--shots", SHOT]);
  assert.equal(run.status, 0, run.stderr);
});

test("a user name with capitals gives a lowercase project name, not dashes", () => {
  const f = fakeRoot({ user: "John.Doe" });
  const run = f.run(["--dry-run", "screen"], { LANSTAGE_SHOTS_PROJECT: "" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, / -p lanstage-shots-john-doe-[0-9a-f]{8} /);
});

test("a reused stack forces the dev seeds, whose demo event earlier calls changed; a fresh one does not", () => {
  const seed = "dev-seed-agenda";
  let f = fakeRoot({ up: [PROJECT] });
  f.keep();
  let run = f.run(["--keep", "--shots", seed]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(f.calls(), /^shots --groups dev-seed --shots dev-seed-agenda .* \[force=1\]$/m);
  f = fakeRoot();
  run = f.run(["--shots", seed], { LANSTAGE_DEMO_SEED_FORCE: "1" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(f.calls(), /^shots --groups dev-seed .* \[force=unset\]$/m);
});

test("the shots pass forces the dev seeds when told the stack is reused", () => {
  const seeds = (env) => {
    const run = spawnSync("scripts/demo-screenshots", ["--dry-run", "--check", "--groups", "dev-seed"], {
      cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env },
    });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.split("\n").filter((l) => /dev-seed/.test(l) && !/\.png/.test(l));
  };
  assert.ok(seeds({ LANSTAGE_DEMO_SEED_FORCE: "" }).every((l) => !l.includes("--force")));
  const forced = seeds({ LANSTAGE_DEMO_SEED_FORCE: "1" });
  assert.equal(forced.length, 5);
  assert.ok(forced.every((l) => l.endsWith(" --force")), forced.join("\n"));
});
