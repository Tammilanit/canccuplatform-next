// .github/dependabot.yml (#1609) against the repo: every lock file, Python project, Dockerfile,
// Compose file and composite action is in a folder Dependabot watches, so a new module is not
// left out silently; each ecosystem updates weekly with minor and patch together and each major
// alone; at most 5 update PRs are open at once; every base image is pinned by a digest
// Dependabot can move; and the majors we cannot take yet are ignored, their minors and patches
// not (#1681). Text, not a YAML parser: it runs on a bare node with no install.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const tracked = (glob) => execFileSync("git", ["ls-files", glob], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
const folders = (glob) => [...new Set(tracked(glob).map((f) => `/${dirname(f)}`.replace(/\/\.$/, "/")))].sort();

// One block per `- package-ecosystem:` entry: its directories, limit, interval and groups.
function blocks() {
  const text = readFileSync(join(ROOT, ".github/dependabot.yml"), "utf8");
  return text
    .split(/^  - package-ecosystem: /m)
    .slice(1)
    .map((block) => {
      const ecosystem = block.split("\n")[0].trim().replace(/^"(.*)"$/, "$1");
      const dirs = (block.match(/^    directories:\n((?: {6}- .*\n)+)/m)?.[1] ?? "")
        .split("\n")
        .filter(Boolean)
        .map((l) => l.replace(/^ {6}- /, "").replace(/\s+#.*$/, "").replace(/^"(.*)"$/, "$1"));
      const groups = (block.split(/^    groups:\n/m)[1] ?? "")
        .split(/^ {6}(?=[\w-]+:\n)/m)
        .filter((g) => /^[\w-]+:\n/.test(g))
        .map((g) => ({
          name: g.split(":")[0],
          appliesTo: g.match(/^ {8}applies-to: (\S+)/m)?.[1],
          updateTypes: g.match(/^ {8}update-types: \[(.*)\]/m)?.[1].split(",").map((s) => s.trim().replace(/"/g, "")),
          groupBy: g.match(/^ {8}group-by: (\S+)/m)?.[1],
        }));
      // `ignore:` stands before `groups:`; each entry is a dependency-name and its update-types.
      const ignores = (block.match(/^    ignore:\n((?: {6,}.*\n|\s*#.*\n)+)/m)?.[1] ?? "")
        .split(/^ {6}- /m)
        .slice(1)
        .map((e) => ({
          name: e.match(/^dependency-name: "?([^"\s]+)"?/)?.[1],
          updateTypes: e.match(/update-types: \[(.*)\]/)?.[1].split(",").map((s) => s.trim().replace(/"/g, "")),
        }));
      return {
        ecosystem,
        dirs,
        ignores,
        limit: Number(block.match(/^    open-pull-requests-limit: (\d+)/m)?.[1]),
        interval: block.match(/^      interval: (\S+)/m)?.[1],
        groups,
      };
    });
}

const block = (ecosystem) => blocks().find((b) => b.ecosystem === ecosystem) ?? assert.fail(`no ${ecosystem} entry`);
const missing = (want, have) => want.filter((d) => !have.includes(d));

test("every lock file, Python project, Dockerfile, Compose file and action is watched", () => {
  assert.deepEqual(missing(folders("*package-lock.json"), block("npm").dirs), [], "npm folders not in dependabot.yml");
  assert.deepEqual(missing(folders("*pyproject.toml"), block("pip").dirs), [], "Python projects not in dependabot.yml");
  assert.deepEqual(missing(folders("*Dockerfile*").filter((d) => tracked(`${d.slice(1)}/Dockerfile*`).some((f) => !f.endsWith(".dockerignore"))), block("docker").dirs), [], "Dockerfiles not in dependabot.yml");
  assert.deepEqual(missing(folders("*compose*.yml"), block("docker-compose").dirs), [], "Compose files not in dependabot.yml");
  assert.deepEqual(missing(["/", ...folders(".github/actions/*/action.yml")], block("github-actions").dirs), [], "actions not in dependabot.yml");
});

test("no watched folder is gone", () => {
  for (const { ecosystem, dirs } of blocks()) {
    for (const d of dirs) assert.ok(tracked(d === "/" ? ".github/workflows" : d.slice(1)).length, `${ecosystem}: ${d} has no tracked files`);
  }
});

test("each ecosystem: weekly, minor and patch in one PR, each major alone across folders", () => {
  for (const b of blocks()) {
    assert.equal(b.interval, "weekly", `${b.ecosystem}: interval`);
    const minor = b.groups.find((g) => g.updateTypes?.join() === "minor,patch");
    assert.ok(minor, `${b.ecosystem}: no group of minor and patch updates`);
    assert.equal(minor.appliesTo, "version-updates", `${b.ecosystem}: ${minor.name} applies-to`);
    const major = b.groups.find((g) => g.updateTypes?.join() === "major");
    assert.ok(major, `${b.ecosystem}: no group of major updates`);
    assert.equal(major.groupBy, "dependency-name", `${b.ecosystem}: ${major.name} must be one PR per dependency`);
    assert.equal(major.appliesTo, "version-updates", `${b.ecosystem}: ${major.name} applies-to`);
    // A security update is never held for the weekly group: no group applies to them.
    assert.ok(!b.groups.some((g) => g.appliesTo === "security-updates"), `${b.ecosystem}: security updates are grouped`);
  }
});

test("at most 5 update PRs open at once", () => {
  const all = blocks();
  for (const b of all) assert.ok(b.limit >= 1, `${b.ecosystem}: open-pull-requests-limit`);
  assert.ok(all.reduce((n, b) => n + b.limit, 0) <= 5, "the limits add up to more than 5");
});

test("every base image is pinned by digest", () => {
  const pin = /@sha256:[0-9a-f]{64}(\s|$)/;
  const unpinned = [];
  for (const f of tracked("*Dockerfile*").filter((f) => !f.endsWith(".dockerignore"))) {
    readFileSync(join(ROOT, f), "utf8")
      .split("\n")
      .forEach((l, i) => {
        // `FROM <stage>` names an earlier stage of the same file, not an image.
        const m = l.match(/^FROM\s+(?:--platform=\S+\s+)?(\S+)/i);
        if (m && m[1].includes(":") && !pin.test(l)) unpinned.push(`${f}:${i + 1}: ${l}`);
      });
  }
  for (const f of tracked("deploy/*compose*.yml")) {
    readFileSync(join(ROOT, f), "utf8")
      .split("\n")
      .forEach((l, i) => {
        if (/^\s+image:\s/.test(l) && !pin.test(l)) unpinned.push(`${f}:${i + 1}: ${l.trim()}`);
      });
  }
  assert.deepEqual(unpinned, []);
});

test("the TypeScript and Postgres majors wait, their minor and patch updates come", () => {
  const ignored = blocks().flatMap((b) => b.ignores.map((i) => ({ ecosystem: b.ecosystem, ...i })));
  // Only a major is ever ignored: a version or a minor left out would hide fixes too.
  for (const i of ignored) assert.deepEqual(i.updateTypes, ["version-update:semver-major"], `${i.ecosystem}: ${i.name} ignores more than its major`);
  assert.deepEqual(
    ignored.map((i) => `${i.ecosystem} ${i.name}`),
    ["npm typescript", "docker-compose postgres"],
  );
});
