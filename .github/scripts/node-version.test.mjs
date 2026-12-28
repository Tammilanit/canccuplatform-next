// One Node major for what we ship and what CI tests on (#1623): the base images of the
// Dockerfiles, every `node-version:` of the workflows and composite actions, each package's
// `engines` floor and its `@types/node`. Dependabot bumps the Dockerfiles alone (#1621); this
// test turns such a PR red until the rest follows in the same PR. Also one `actions/checkout`
// and one `actions/setup-node` major across the workflows. Text, not a YAML parser: it runs on
// a bare node with no install.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const tracked = (...globs) => execFileSync("git", ["ls-files", ...globs], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
const read = (file) => readFileSync(join(ROOT, file), "utf8");

// Every place that names a Node major, as "<file>: <what>" → major.
function nodeMajors() {
  const found = [];
  for (const file of tracked("*Dockerfile*").filter((f) => !f.endsWith(".dockerignore"))) {
    for (const m of read(file).matchAll(/^FROM\s+(?:--\S+\s+)*node:(\d+)/gm)) found.push({ where: `${file}: FROM node`, major: Number(m[1]) });
  }
  for (const file of tracked(".github/workflows/*.yml", ".github/actions/*/action.yml")) {
    for (const m of read(file).matchAll(/^\s*node-version:\s*["']?(\S+?)["']?\s*$/gm)) found.push({ where: `${file}: node-version`, major: Number(m[1].split(".")[0]) });
  }
  for (const file of tracked("*package.json").filter((f) => !f.includes("node_modules/"))) {
    const pkg = JSON.parse(read(file));
    const engine = pkg.engines?.node;
    if (engine) found.push({ where: `${file}: engines.node ${engine}`, major: Number(engine.match(/(\d+)/)?.[1]) });
    const types = pkg.devDependencies?.["@types/node"] ?? pkg.dependencies?.["@types/node"];
    if (types) found.push({ where: `${file}: @types/node ${types}`, major: Number(types.match(/(\d+)/)?.[1]) });
  }
  return found;
}

test("the images, CI and the packages name one Node major", () => {
  const found = nodeMajors();
  assert.ok(found.some((f) => f.where.includes("FROM node")), "no Dockerfile on a node base image found");
  assert.ok(found.some((f) => f.where.includes("node-version")), "no node-version in the workflows found");
  for (const f of found) assert.ok(Number.isInteger(f.major), `cannot read a Node major from ${f.where}`);
  const majors = [...new Set(found.map((f) => f.major))];
  assert.equal(majors.length, 1, `more than one Node major:\n${found.map((f) => `  ${f.major}  ${f.where}`).join("\n")}`);
});

// Dependabot may move an action in part (#1619), and #1681 found setup-node a major behind.
for (const action of ["actions/checkout", "actions/setup-node"]) {
  test(`every workflow uses one ${action} major`, () => {
    const found = [];
    const uses = new RegExp(`uses:\\s*${action}@(\\S+)(?:\\s*#\\s*(\\S+))?`, "g");
    for (const file of tracked(".github/workflows/*.yml", ".github/actions/*/action.yml")) {
      // A tag (`@v7`) or a commit pin with its tag in the comment (`@<sha> # v7.0.1`).
      for (const m of read(file).matchAll(uses)) {
        const tag = /^v\d/.test(m[1]) ? m[1] : m[2];
        found.push({ where: `${file}: ${action}@${m[1]}`, major: Number(tag?.match(/^v(\d+)/)?.[1]) });
      }
    }
    assert.ok(found.length > 0, `no ${action} found`);
    for (const f of found) assert.ok(Number.isInteger(f.major), `cannot read a major from ${f.where}`);
    const majors = [...new Set(found.map((f) => f.major))];
    assert.equal(majors.length, 1, `more than one ${action} major:\n${found.map((f) => `  v${f.major}  ${f.where}`).join("\n")}`);
  });
}

test("setup-node is on v7 or later", () => {
  for (const file of tracked(".github/workflows/*.yml", ".github/actions/*/action.yml")) {
    for (const m of read(file).matchAll(/uses:\s*actions\/setup-node@v(\d+)/g)) assert.ok(Number(m[1]) >= 7, `${file}: actions/setup-node@v${m[1]}`);
  }
});
