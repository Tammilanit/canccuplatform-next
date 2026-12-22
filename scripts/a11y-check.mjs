// The weekly run's accessibility check (docs/ci.md#weekly, #575): axe-core's WCAG 2.1 A and AA
// rules on every page the screenshots open at one URL (scripts/demo-screenshots-pages.mjs, so a
// new page is checked too) and on the screen's first view, signed in with the CI stub's cookie.
// Serious and critical findings fail; the rest are listed. scripts/a11y-check runs it in the
// Playwright image, in Caddy's network namespace, as scripts/demo-screenshots does.
// Usage: node scripts/a11y-check.mjs --base URL --out DIR [--dry-run] | --imports
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { SESSION, DEMO_HOST } from "../modules/screen/test/stack/client.mjs";
import { CHECK_IN, PAGES } from "./demo-screenshots-pages.mjs";
import { cookieOn, firstLine } from "./demo-screenshots-shot.mjs";

const FAILS = ["serious", "critical"];
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

// The check-in page needs a fresh arrival code, which only the screenshots' own run makes.
export const PAGES_TO_CHECK = [
  ...PAGES.filter(([, path]) => path !== CHECK_IN),
  ["screen-first-view", "/screen/", { width: 1920, height: 1080 }],
];

/**
 * Why a page's answer is not the page itself, or null when it is: an error page (401, 404, 502)
 * or the sign-in page a rejected session is sent on to (which answers 200) would pass axe clean.
 */
export function reached(res) {
  if (!res) return "answered nothing";
  if (res.status() < 200 || res.status() >= 300) return `answered HTTP ${res.status()}`;
  if (res.request().redirectedFrom()) return `was sent on to ${new URL(res.url()).pathname}`;
  return null;
}

/**
 * The repo files `entry` loads, itself included, sorted and relative to `root`: its relative
 * imports, followed through every file they import. scripts/a11y-check copies exactly these into
 * the Playwright image, so a new import cannot be missed as a hand list missed one (#884).
 */
export function localImports(root, entry) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    // Comments first, so an import named in one is not followed. Strings are matched in the same
    // pass and kept, so a `/*` or `//` inside one (`accept: "*/*"`) starts no comment. Then
    // `from "./x"` (imports and re-exports), `import "./x"` and `import("./x")`; bare and node:
    // specifiers come from the image's npm install or node itself. An escape in a string may be a
    // backslash at a line's end (a continued line), so it takes any character, newlines too. A
    // regex literal goes in the same pass, or its `//` or backtick would start a comment or a
    // string: a `/` is one where an expression starts (after an operator, a bracket, `return` or
    // at a line's start), never after a name, a number or `)`, where it divides.
    const code = readFileSync(file, "utf8").replace(
      /("(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/.*$|(?<=(?:^|[(,=:[!&|?{};]|\breturn|\btypeof)\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/gm,
      (_, string) => string ?? "",
    );
    const specs = code.matchAll(/\b(?:from|import)\s*\(?\s*["'](\.\.?\/[^"']+)["']/g);
    for (const [, spec] of specs) visit(resolve(dirname(file), spec));
  };
  visit(resolve(root, entry));
  return [...seen].map((f) => relative(root, f)).sort();
}

// axe goes in as an inline script, which a page's `script-src 'self'` refuses; axe only reads the
// page, so lifting the policy in this browser changes none of its findings.
export const contextOptions = (viewport) => ({ viewport, bypassCSP: true });

export const failing = (results) =>
  results.filter((r) => r.error || r.violations.some((v) => FAILS.includes(v.impact)));

export function markdown(results) {
  const clean = results.filter((r) => !r.error && !r.violations.length).length;
  const rows = results.flatMap((r) =>
    r.error
      ? [`| ${r.name} | ${r.path} | not checked | ${r.error} | | |`]
      : r.violations.map((v) => `| ${r.name} | ${r.path} | ${v.impact} | ${v.id} | ${v.nodes.length} | ${v.help} |`),
  );
  return [
    "# Accessibility (axe-core, WCAG 2.1 A and AA)",
    "",
    `${clean} of ${results.length} pages clean; serious and critical findings fail the run.`,
    "",
    "| Page | Path | Impact | Rule | Elements | Help |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
}

async function main() {
  const { values } = parseArgs({
    options: {
      base: { type: "string" },
      out: { type: "string" },
      "dry-run": { type: "boolean" },
      imports: { type: "boolean" },
    },
  });
  if (values.imports) {
    const root = join(dirname(new URL(import.meta.url).pathname), "..");
    for (const f of localImports(root, "scripts/a11y-check.mjs")) console.log(f);
    return 0;
  }
  const base = new URL(values.base ?? "http://127.0.0.1");
  const at = (path) => `http://${DEMO_HOST}${base.port ? `:${base.port}` : ""}${path}`;
  if (values["dry-run"]) {
    for (const [name, path] of PAGES_TO_CHECK) console.log(`  ${name}  ${at(path)}`);
    return 0;
  }
  const { chromium } = await import("playwright-core");
  const axe = join(process.cwd(), "node_modules/axe-core/axe.min.js");
  const browser = await chromium.launch();
  const results = [];
  for (const [name, path, viewport] of PAGES_TO_CHECK) {
    const context = await browser.newContext(contextOptions(viewport));
    await context.addCookies([cookieOn(SESSION)]);
    const page = await context.newPage();
    try {
      const why = reached(await page.goto(at(path), { waitUntil: "load", timeout: 30_000 }));
      if (why !== null) throw new Error(why);
      await page.waitForTimeout(500);
      await page.addScriptTag({ path: axe });
      const { violations } = await page.evaluate(
        (tags) => globalThis.axe.run(document, { runOnly: { type: "tag", values: tags } }),
        TAGS,
      );
      results.push({ name, path, violations: violations.map(({ id, impact, help, nodes }) => ({ id, impact, help, nodes })) });
      console.log(`${violations.length ? "found" : "ok   "} ${name} (${violations.length})`);
    } catch (err) {
      results.push({ name, path, error: firstLine(err) });
      console.log(`FAIL ${name}: ${firstLine(err)}`);
    }
    await context.close();
  }
  await browser.close();
  mkdirSync(values.out, { recursive: true });
  writeFileSync(join(values.out, "a11y.json"), `${JSON.stringify(results, null, 2)}\n`);
  writeFileSync(join(values.out, "a11y.md"), markdown(results));
  const bad = failing(results);
  for (const r of bad) console.log(`FAIL accessibility of ${r.name} (${r.path})`);
  return bad.length ? 1 : 0;
}

// argv[1] is missing when the module is imported (`node -e`), and a link is resolved so a run
// through one still runs, as scripts/discord-frame.mjs does.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exit(await main());
}
