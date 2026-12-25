#!/usr/bin/env node
// What a rerun of a pull request's weekly `screens` leg shoots again (docs/ci.md#weekly, #1345):
// a rerun of the whole choice took about 85 minutes for one flaky shot. The leg leaves a record
// in its artifact (`shots-run.log`, the shots step's output, and `shots-run.status`, its exit
// code, written only when the step ran to its end); a rerun downloads that artifact, shoots only
// what failed and keeps the rest. Anything it cannot place shoots the whole choice again, as a
// first attempt does: a missing or unfinished record, an `error:` line (a seed, the wrapper), a
// failure with no FAIL line, a pass cut off before its last line, or a FAIL line that names no
// shot, screen view or group.
// It knows the shots only through the checked-out wrapper's dry run, so the base leg runs it at the
// step tag with the tag's own scripts (copied from this commit; it imports only Node).
// Usage: node weekly-rerun.mjs --dir DIR --groups LIST [--select=FLAGS] [--wrapper PATH]
//          [--summary FILE]   KEY=value lines for $GITHUB_OUTPUT:
//   mode=full|reuse|some  the whole choice, nothing (every shot passed), or only:
//   groups=LIST           the groups to shoot again: a page group runs whole, as in a shard;
//   select=FLAGS          the screens' options, with --shots naming only the failed ones;
//   pngs=NAMES            the failed shots' PNGs, which the step removes before it shoots, so
//                         one the rerun does not take again cannot pass for a new one.
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";

const run = promisify(execFile);

/** The names of a log's FAIL lines, each cut before its first `: `, once each in order. */
export const failures = (log) => [
  ...new Set([...log.matchAll(/^FAIL (.+?)(?::(?: |$)|$)/gm)].map(([, name]) => name.trim())),
];

/**
 * Whether every pass in a log that printed a FAIL line ran to its end (#1588). Each pass ends with
 * its own `demo-screenshots[-x]: N failed` (or `N views in`) line, which counts the FAIL lines
 * since the pass before; a pass cut off before it leaves FAIL lines that no such line counts, and
 * the shots it never got to would be left out of a partial rerun. The step's own line for a shot a
 * rerun did not take again comes after every pass and belongs to none.
 */
export function passesFinished(log) {
  let open = 0;
  for (const line of log.split("\n")) {
    if (line.startsWith("FAIL ")) {
      if (!line.endsWith(": not taken again on the rerun")) open++;
      continue;
    }
    const end = /^demo-screenshots(?:-[\w-]+)?: (\d+) (failed|views in )/.exec(line);
    if (end) {
      if (open !== (end[2] === "failed" ? Number(end[1]) : 0)) return false;
      open = 0;
    }
  }
  return open === 0;
}

const words = (select) => select.split(/\s+/).filter(Boolean);
// Named shots are taken whole: `--part` would cut them as it cuts a screens half (#1550).
const withoutShots = (select) => select.replace(/(^|\s)--(shots|part) \S+/g, "").trim();

/**
 * The rerun of a leg whose previous attempt ended with `status` and `log`. `groups` and `select`
 * are the leg's own choice, `listed` each group's PNG names in it, and `isView(name)` whether the
 * screens take a view of that name (a strip or a surge fails as a whole, under its view's name).
 */
export function plan({ status, log, groups, select = "", listed, isView }) {
  const full = (why) => ({ mode: "full", why, groups, select, pngs: [] });
  if (!/^\d+$/.test(String(status ?? "").trim())) return full("no finished attempt before this one");
  if (Number(status) === 0) return { mode: "reuse", why: "every shot passed", groups: [], select: "", pngs: [] };
  if (/^error:/m.test(log)) return full("the attempt before failed outside its shots (an error: line)");
  const names = failures(log);
  if (names.length === 0) return full("the attempt before failed with no FAIL line");
  if (!passesFinished(log)) return full("a pass of the attempt before was cut off after its FAIL lines");
  const whole = new Set();
  const screens = [];
  const pngs = [];
  for (const name of names) {
    const group = groups.find((g) => listed.get(g)?.has(name));
    if (group) {
      pngs.push(name);
      if (group === "screens") screens.push(name);
      else whole.add(group);
    } else if (groups.includes("screens") && isView(name)) {
      screens.push(name);
    } else if (name.split(" ")[0] === "guard" && groups.some((g) => g === "guard" || g === "fit")) {
      // The guard and the fit sweep both print `FAIL guard …`: either may have failed it.
      for (const g of ["guard", "fit"]) if (groups.includes(g)) whole.add(g);
    } else if (groups.includes(name.split(" ")[0])) {
      whole.add(name.split(" ")[0]);
    } else {
      return full(`FAIL ${name} names no shot, screen view or group`);
    }
  }
  // A group run whole takes the shard's own choice: the guard's themes and half, the pages' --book.
  let screenSelect = select;
  if (screens.length && !whole.has("screens")) {
    whole.add("screens");
    screenSelect = [withoutShots(select), `--shots ${screens.join(",")}`].filter(Boolean).join(" ");
  }
  return {
    mode: "some",
    why: `${names.length} failed: ${names.join(", ")}`,
    groups: groups.filter((g) => whole.has(g)),
    select: screenSelect,
    pngs,
  };
}

/** The PNG names a wrapper's dry run lists, one `  NAME.png  URL` line each. */
const pngsOf = (stdout) => new Set([...stdout.matchAll(/^ +(\S+)\.png +/gm)].map(([, n]) => n));

async function main() {
  const { values: o } = parseArgs({
    options: {
      dir: { type: "string" },
      groups: { type: "string" },
      select: { type: "string", default: "" },
      wrapper: { type: "string", default: "scripts/demo-screenshots" },
      summary: { type: "string" },
    },
  });
  if (!o.dir || !o.groups) {
    console.error("usage: weekly-rerun.mjs --dir DIR --groups LIST [--select=FLAGS] [--wrapper PATH] [--summary FILE]");
    process.exit(2);
  }
  const groups = o.groups.split(",").filter(Boolean);
  const read = (file) => (existsSync(join(o.dir, file)) ? readFileSync(join(o.dir, file), "utf8") : null);
  const status = read("shots-run.status");
  const log = read("shots-run.log") ?? "";
  const dry = async (args) =>
    pngsOf((await run(o.wrapper, ["--dry-run", ...args], { maxBuffer: 16 << 20 })).stdout);
  let out;
  if (status === null || Number(status) === 0) {
    out = plan({ status, log, groups, select: o.select, listed: new Map(), isView: () => false });
  } else {
    const listed = new Map(
      await Promise.all(groups.map(async (g) => [g, await dry(["--groups", g, ...words(o.select)])])),
    );
    // A name the choice does not list may be a view: the wrapper lists that view's shots.
    const views = new Set();
    for (const name of failures(log))
      if (groups.includes("screens") && ![...listed.values()].some((s) => s.has(name))) {
        const shots = await dry(["--groups", "screens", ...words(withoutShots(o.select)), "--shots", name]);
        if (shots.size) views.add(name);
      }
    out = plan({ status, log, groups, select: o.select, listed, isView: (n) => views.has(n) });
  }
  console.log(`mode=${out.mode}`);
  console.log(`groups=${out.groups.join(",")}`);
  console.log(`select=${out.select}`);
  console.log(`pngs=${out.pngs.join(" ")}`);
  console.log(`why=${out.why}`);
  if (o.summary) {
    const what = {
      full: "shoots the whole choice again",
      reuse: "keeps every shot of the attempt before",
      some: `shoots again only ${out.groups.join(", ")}${out.select ? ` (${out.select})` : ""}, and keeps the rest of the attempt before`,
    }[out.mode];
    appendFileSync(o.summary, `### Rerun\nThis attempt ${what}: ${out.why}.\n\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`weekly-rerun: ${err.message}`);
    process.exit(2);
  });
}
