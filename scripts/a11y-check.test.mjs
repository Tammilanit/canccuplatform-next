// Tests of scripts/a11y-check.mjs (docs/ci.md#weekly): which pages it checks and which of axe's
// findings fail the weekly run. The browser run itself is the weekly run's.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { PAGES_TO_CHECK, contextOptions, failing, localImports, markdown, reached } from "./a11y-check.mjs";

const ROOT = new URL("..", import.meta.url).pathname;

test("every page of the screenshots that opens at one URL is checked, plus the screen's own first view", () => {
  const paths = PAGES_TO_CHECK.map(([, path]) => path);
  assert.ok(paths.includes("/admin/settings"));
  assert.ok(paths.includes("/agenda/add"));
  assert.ok(paths.includes("/screen/"), "the screen as a fresh device opens it");
  assert.ok(!paths.some((p) => p.startsWith("@")), "no placeholder path, such as the check-in's fresh code");
});

const result = (name, ...impacts) => ({
  name,
  path: `/${name}`,
  violations: impacts.map((impact, i) => ({ id: `rule-${i}`, impact, help: `help ${i}`, nodes: [{}, {}] })),
});

test("serious and critical violations fail; moderate and minor are only listed", () => {
  const results = [result("a", "minor", "moderate"), result("b", "serious"), result("c", "critical", "minor")];
  assert.deepEqual(failing(results).map((r) => r.name), ["b", "c"]);
});

test("a page that could not be checked fails too", () => {
  assert.deepEqual(failing([{ name: "x", path: "/x", error: "timeout" }]).map((r) => r.name), ["x"]);
});

test("the report lists every finding by page, with its impact and how many elements", () => {
  const md = markdown([result("b", "serious"), { name: "x", path: "/x", error: "timeout" }, result("ok")]);
  assert.match(md, /\| b \| \/b \| serious \| rule-0 \| 2 \| help 0 \|/);
  assert.match(md, /\| x \| \/x \| not checked \| timeout \|/);
  assert.match(md, /1 of 3 pages clean/);
});

// #586: an error page, or the sign-in page a rejected session is sent on to, is no page checked.
test("a page counts as reached only when it answered 2xx at its own address", () => {
  const res = (status, from = null, url = "http://demo.example/agenda/add") => ({
    status: () => status,
    url: () => url,
    request: () => ({ redirectedFrom: () => from }),
  });
  assert.equal(reached(res(200)), null);
  assert.equal(reached(res(404)), "answered HTTP 404");
  assert.equal(reached(res(502)), "answered HTTP 502");
  assert.equal(reached(null), "answered nothing");
  assert.equal(
    reached(res(200, {}, "http://demo.example/admin/sign-in")),
    "was sent on to /admin/sign-in",
  );
});

// #884: scripts/a11y-check copied a hand list of files, and a new import broke the weekly run.
test("the files the check needs are found from the imports, readability.mjs among them", () => {
  const files = localImports(ROOT, "scripts/a11y-check.mjs");
  for (const f of [
    "scripts/a11y-check.mjs",
    "scripts/demo-screenshots-pages.mjs",
    "scripts/demo-screenshots-shot.mjs",
    "modules/screen/test/stack/client.mjs",
    "modules/screen/test/stack/readability.mjs",
  ])
    assert.ok(files.includes(f), f);
});

test("a copy of only those files runs the check's dry run", () => {
  const work = mkdtempSync(join(tmpdir(), "a11y-imports-"));
  try {
    for (const f of localImports(ROOT, "scripts/a11y-check.mjs")) {
      mkdirSync(join(work, dirname(f)), { recursive: true });
      copyFileSync(join(ROOT, f), join(work, f));
    }
    const out = execFileSync(process.execPath, ["scripts/a11y-check.mjs", "--dry-run"], { cwd: work, encoding: "utf8" });
    assert.match(out, /\/screen\//);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("imports are followed through ../ paths, re-exports, dynamic imports and cycles; packages and comments are not", () => {
  const root = mkdtempSync(join(tmpdir(), "a11y-imports-"));
  const put = (f, src) => {
    mkdirSync(join(root, dirname(f)), { recursive: true });
    writeFileSync(join(root, f), src);
  };
  try {
    put("a/entry.mjs", 'import { x } from "../b/one.mjs";\nimport "node:fs";\nimport y from "playwright-core";\nconst z = await import("./lazy.mjs");\n');
    put("b/one.mjs", 'export {\n  w,\n} from \'./two.mjs\';\nexport const x = 1;\n');
    put("b/two.mjs", 'import { x } from "./one.mjs";\nexport const w = x;\n');
    put(
      "a/lazy.mjs",
      '// Not this: import "./gone.mjs"\n/* nor from "./gone.mjs" */\nexport default "http://x"; // from "./gone.mjs"\n',
    );
    assert.deepEqual(localImports(root, "a/entry.mjs"), ["a/entry.mjs", "a/lazy.mjs", "b/one.mjs", "b/two.mjs"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a comment marker inside a string hides no import, and a comment right after code is not followed", () => {
  const root = mkdtempSync(join(tmpdir(), "a11y-strings-"));
  const put = (f, src) => writeFileSync(join(root, f), src);
  try {
    put(
      "entry.mjs",
      [
        'const headers = { accept: "*/*" };',
        'import { a } from "./a.mjs";',
        "const glob = '*/';",
        'import { b } from "./b.mjs";',
        'x();// from "./gone.mjs"',
        'const t = `/* ${a} */`; import "./c.mjs";',
        "",
      ].join("\n"),
    );
    for (const f of ["a.mjs", "b.mjs", "c.mjs"]) put(f, "export const a = 1, b = 2;\n");
    assert.deepEqual(localImports(root, "entry.mjs"), ["a.mjs", "b.mjs", "c.mjs", "entry.mjs"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a string or template continued with a backslash at a line's end still ends where it ends", () => {
  const root = mkdtempSync(join(tmpdir(), "a11y-continued-"));
  const put = (f, src) => writeFileSync(join(root, f), src);
  try {
    put(
      "entry.mjs",
      [
        "const cmd = `run \\",
        "  x`;",
        '// old: import { b } from "./gone.mjs";',
        'import { a } from "./a.mjs";',
        "const y = `z`;",
        "",
      ].join("\n"),
    );
    put("a.mjs", "export const a = 1;\n");
    assert.deepEqual(localImports(root, "entry.mjs"), ["a.mjs", "entry.mjs"]);
    put("quoted.mjs", ['const s = "/* \\', '"; import { a } from "./a.mjs"; // */', ""].join("\n"));
    assert.deepEqual(localImports(root, "quoted.mjs"), ["a.mjs", "quoted.mjs"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a regex literal starts no comment and no template string", () => {
  const root = mkdtempSync(join(tmpdir(), "a11y-regex-"));
  const put = (f, src) => writeFileSync(join(root, f), src);
  try {
    put(
      "entry.mjs",
      [
        'const re = /\\/\\//g; import "./a.mjs";',
        "const tick = /`/;",
        '// import "./gone.mjs"',
        "const n = 4 / 2 / 1;",
        'if (/[/`]/.test(x)) import("./b.mjs");',
        "",
      ].join("\n"),
    );
    for (const f of ["a.mjs", "b.mjs"]) put(f, "export const a = 1;\n");
    assert.deepEqual(localImports(root, "entry.mjs"), ["a.mjs", "b.mjs", "entry.mjs"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the CLI lists them one per line for scripts/a11y-check to copy", () => {
  const out = execFileSync(process.execPath, ["scripts/a11y-check.mjs", "--imports"], { cwd: ROOT, encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), localImports(ROOT, "scripts/a11y-check.mjs"));
});

test("imported with no script path the module loads, and run through a link the CLI still answers", () => {
  const url = new URL("./a11y-check.mjs", import.meta.url).href;
  execFileSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(url)})`], { cwd: ROOT });
  const dir = mkdtempSync(join(tmpdir(), "a11y-link-"));
  try {
    const link = join(dir, "check.mjs");
    symlinkSync(join(ROOT, "scripts/a11y-check.mjs"), link);
    const out = execFileSync(process.execPath, [link, "--imports"], { cwd: ROOT, encoding: "utf8" });
    assert.deepEqual(out.trim().split("\n"), localImports(ROOT, "scripts/a11y-check.mjs"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// #884: axe goes in as an inline script, which a page's `script-src 'self'` refused on 11 pages.
test("the browser ignores the pages' Content Security Policy, at each page's own size", () => {
  const viewport = { width: 390, height: 844 };
  assert.deepEqual(contextOptions(viewport), { viewport, bypassCSP: true });
});
