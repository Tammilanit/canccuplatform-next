/**
 * The organiser pages open no browser dialog (#1603): no script under a module's static folder
 * calls `confirm`, `alert` or `prompt`, which draw the browser's own grey box. They ask on the
 * page or offer Undo instead (packages/ui undo.js). `beforeunload`, the only way to keep unsaved
 * work when a tab closes, is allowed where BEFOREUNLOAD names the reason (step 14 plan, Q4 A).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

export const BEFOREUNLOAD: Record<string, string> = {
  "modules/screen/static/studio-playlist-editor.js":
    "the playlist is saved only on Save; closing the tab would lose its unsaved items",
};

// A call of the global, bare or through window, globalThis or self; a method of another object
// (a PWA install prompt's `prompt()`) is not one.
const CALL = /(?<![\w$.])(?:(?:window|globalThis|self)\s*\.\s*)?(confirm|alert|prompt)\s*\(/g;

/** The code without its comments (strings stay: a dialog's call is never inside one). */
function code(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

/** `file:line: what` for every browser dialog in `text`. */
export function dialogsIn(file: string, text: string): string[] {
  const found: string[] = [];
  const lines = code(text).split("\n");
  lines.forEach((line, i) => {
    for (const m of line.matchAll(CALL)) found.push(`${file}:${String(i + 1)}: ${m[1] ?? ""}()`);
    if (/\bbeforeunload\b/.test(line) && BEFOREUNLOAD[file] === undefined)
      found.push(`${file}:${String(i + 1)}: beforeunload`);
  });
  return found;
}

const SKIP = new Set(["node_modules", "dist", "test", "tests", ".venv"]);

function scripts(dir: string, inStatic: boolean, out: string[]): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const path = join(dir, e.name);
    if (e.isDirectory()) scripts(path, inStatic || e.name === "static", out);
    else if (inStatic && e.name.endsWith(".js")) out.push(path);
  }
}

/** Every organiser script: the `.js` files under each module's static folders. */
export function organiserScripts(root: string): string[] {
  const out: string[] = [];
  scripts(join(root, "modules"), false, out);
  return out.map((p) => relative(root, p)).sort();
}

export function dialogs(root: string): string[] {
  return organiserScripts(root).flatMap((f) => dialogsIn(f, readFileSync(join(root, f), "utf8")));
}
