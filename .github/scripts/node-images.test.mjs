// The Node modules' images ship without npm, npx or corepack (#1665): the runtime stage starts
// `node dist/main.js`, and the copy of `tar` bundled in npm was all 22 high holes the weekly
// image scan found in each Node image. The build stage keeps them. Text, not a Dockerfile or YAML
// parser: it runs on a bare node with no install, as node-version.test.mjs does.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const tracked = (...globs) => execFileSync("git", ["ls-files", ...globs], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
const read = (file) => readFileSync(join(ROOT, file), "utf8");

// What the runtime stage removes: the global node_modules holds npm (and corepack, where a Node
// release still bundles it), and the links in bin point into it.
export const REMOVED = ["/usr/local/lib/node_modules", "/usr/local/bin/npm", "/usr/local/bin/npx", "/usr/local/bin/corepack"];
const TOOL = /\b(npm|npx|corepack)\b/;

/** What is wrong with a Dockerfile's last stage on a node base image, or [] when it ships no npm. */
export function npmLeft(dockerfile) {
  const stages = dockerfile.split(/^(?=FROM\s)/m).filter((s) => /^FROM\s/.test(s));
  const last = stages.at(-1);
  if (last === undefined || !/^FROM\s+(?:--\S+\s+)*node:/.test(last)) return [];
  // Continuation lines joined, comments dropped: one instruction per entry.
  const lines = last
    .replace(/\\\n/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"));
  const removal = lines.findIndex((l) => /^RUN\s+rm\s+-rf\s/.test(l) && REMOVED.every((p) => l.split(/\s+/).includes(p)));
  const problems = [];
  if (removal === -1) problems.push(`no \`RUN rm -rf ${REMOVED.join(" ")}\` in the runtime stage`);
  for (const [i, l] of lines.entries()) if (i !== removal && TOOL.test(l)) problems.push(`the runtime stage calls ${l.match(TOOL)[1]}: ${l}`);
  return problems;
}

test("npmLeft passes a runtime stage that removes npm, and names one that keeps or calls it", () => {
  const build = "FROM node:26-slim AS build\nRUN npm ci\n";
  const rm = `RUN rm -rf ${REMOVED.join(" ")}\n`;
  assert.deepEqual(npmLeft(`${build}FROM node:26-slim\n# npm stays out\n${rm}CMD ["node", "dist/main.js"]\n`), []);
  assert.deepEqual(npmLeft(`${build}FROM node:26-slim\nCMD ["node", "dist/main.js"]\n`), [`no \`RUN rm -rf ${REMOVED.join(" ")}\` in the runtime stage`]);
  assert.match(npmLeft(`${build}FROM node:26-slim\nRUN rm -rf /usr/local/bin/npm /usr/local/bin/npx\n`)[0], /^no `RUN rm/, "a removal that leaves npm's own folder"); // prettier-ignore
  assert.deepEqual(npmLeft(`${build}FROM node:26-slim\n${rm}CMD ["npm", "start"]\n`), ['the runtime stage calls npm: CMD ["npm", "start"]']);
  assert.deepEqual(npmLeft(`${build}FROM node:26-slim\nRUN apt-get update \\\n && rm -rf /var/lib/apt/lists/*\n${rm}`), []);
  assert.deepEqual(npmLeft("FROM python:3.12-slim\nRUN pip install npm-tools\n"), [], "not a Node image");
});

test("every Node module's runtime stage removes npm, npx and corepack and never calls them", () => {
  const files = tracked("modules/*/Dockerfile");
  const node = files.filter((f) => /^FROM\s+(?:--\S+\s+)*node:/m.test(read(f)));
  assert.ok(node.length > 0, "no Dockerfile on a node base image found");
  const found = node.flatMap((f) => npmLeft(read(f)).map((p) => `${f}: ${p}`));
  assert.deepEqual(found, [], `Node images that ship npm:\n${found.join("\n")}`);
});

test("no Compose command or health check calls npm, npx or corepack in a running container", () => {
  const found = [];
  for (const file of tracked("deploy/compose*.yml")) {
    for (const [i, line] of read(file).split("\n").entries()) {
      const code = line.replace(/(^|\s)#.*$/, "");
      if (TOOL.test(code)) found.push(`${file}:${i + 1}: ${line.trim()}`);
    }
  }
  assert.deepEqual(found, [], `Compose calls a tool the Node images no longer carry:\n${found.join("\n")}`);
});
