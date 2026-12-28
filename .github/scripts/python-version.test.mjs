// One Python version for what we ship and what CI tests on (#1681): the base images of the
// Dockerfiles, every `python-version:` of the workflows and composite actions, and each
// pyproject.toml's `requires-python` floor, ruff `target-version` and mypy `python_version`.
// Dependabot moves the Dockerfiles alone (#1678); this test turns such a PR red until the rest
// follows in the same PR, as node-version.test.mjs does for Node. Text, not a TOML or YAML
// parser: it runs on a bare node with no install.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const tracked = (...globs) => execFileSync("git", ["ls-files", ...globs], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
const read = (file) => readFileSync(join(ROOT, file), "utf8");

// Every place that names a Python version, as { where, version: "3.N" }.
function pythonVersions(files) {
  const found = [];
  const add = (where, text, re, version = (m) => m[1]) => {
    for (const m of text.matchAll(re)) found.push({ where, version: version(m) });
  };
  for (const [file, text] of files) {
    if (/Dockerfile/.test(file)) add(`${file}: FROM python`, text, /^FROM\s+(?:--\S+\s+)*python:(\d+\.\d+)/gm);
    else if (file.endsWith(".yml")) add(`${file}: python-version`, text, /^\s*python-version:\s*["']?(\S+?)["']?\s*$/gm);
    else if (file.endsWith("pyproject.toml")) {
      add(`${file}: requires-python`, text, /^requires-python\s*=\s*"[>=~]*\s*(\d+\.\d+)/gm);
      // Ruff writes 3.15 as "py315".
      add(`${file}: ruff target-version`, text, /^target-version\s*=\s*"py(\d)(\d+)"/gm, (m) => `${m[1]}.${m[2]}`);
      add(`${file}: mypy python_version`, text, /^python_version\s*=\s*"(\d+\.\d+)"/gm);
    }
  }
  return found;
}

const repoFiles = () =>
  [
    ...tracked("*Dockerfile*").filter((f) => !f.endsWith(".dockerignore")),
    ...tracked(".github/workflows/*.yml", ".github/actions/*/action.yml"),
    ...tracked("*pyproject.toml"),
  ].map((f) => [f, read(f)]);

test("the images, CI and the Python projects name one Python version", () => {
  const found = pythonVersions(repoFiles());
  for (const kind of ["FROM python", "python-version", "requires-python", "ruff target-version", "mypy python_version"]) {
    assert.ok(found.some((f) => f.where.endsWith(kind)), `no ${kind} found`);
  }
  for (const f of found) assert.match(f.version, /^\d+\.\d+$/, `cannot read a Python version from ${f.where}`);
  const versions = [...new Set(found.map((f) => f.version))];
  assert.equal(versions.length, 1, `more than one Python version:\n${found.map((f) => `  ${f.version}  ${f.where}`).join("\n")}`);
});

test("an image on another Python than CI is caught", () => {
  const found = pythonVersions([
    ["modules/x/Dockerfile", "FROM python:3.15-slim@sha256:00\n"],
    [".github/workflows/ci.yml", '      - uses: actions/setup-python@v5\n        with:\n          python-version: "3.12"\n'],
    ["modules/x/pyproject.toml", 'requires-python = ">=3.15"\n[tool.ruff]\ntarget-version = "py315"\n[tool.mypy]\npython_version = "3.15"\n'],
  ]);
  assert.deepEqual(
    found.map((f) => `${f.version} ${f.where}`),
    [
      "3.15 modules/x/Dockerfile: FROM python",
      "3.12 .github/workflows/ci.yml: python-version",
      "3.15 modules/x/pyproject.toml: requires-python",
      "3.15 modules/x/pyproject.toml: ruff target-version",
      "3.15 modules/x/pyproject.toml: mypy python_version",
    ],
  );
});
