// Known holes in the dependencies (0015, #1609): `npm audit` of a lock file fails on high and
// critical advisories, `pip-audit` of a Python project on any finding (it gives no severity, so
// the weekly run's rule stands), unless `audit-ignore.yaml` holds the advisory with a reason and
// an end date that has not passed. On a pull request CI audits only the lock files and projects
// the change touches (`--base`), so a change that touches none costs one `git diff`; the weekly
// run audits them all (`--all`). Text, not a YAML parser: it runs on a bare node with no install.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const IGNORE_FILE = "audit-ignore.yaml";
const KEYS = ["id", "reason", "until"];
const unquote = (v) => {
  const m = v.match(/^(["'])(.*)\1$/);
  return m ? m[2] : v.replace(/\s+#.*$/, "");
};
// A month or day out of range (2027-13-01) is an Invalid Date, whose toISOString() throws.
const isDate = (s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

// The ignore file: `ignore:` and a list of entries with exactly `id`, `reason` and `until`. An entry
// that breaks a rule ignores nothing and is an error, so the PR that adds it fails; one past its
// `until` (the last day it applies) ignores nothing and is named, so its advisory fails again.
export function parseIgnore(text, today) {
  const entries = [];
  const errors = [];
  if (text === null) return { active: [], expired: [], errors };
  let open = false;
  text.split("\n").forEach((raw, i) => {
    const line = raw.replace(/\s+$/, "");
    const n = i + 1;
    const at = `${IGNORE_FILE}:${n}`;
    if (line === "" || /^\s*#/.test(line)) return;
    if (/^ignore:\s*(\[\s*\])?$/.test(line)) return void (open = true);
    const item = open && line.match(/^  - ([\w-]+):\s*(.*)$/);
    const more = open && entries.length && line.match(/^    ([\w-]+):\s*(.*)$/);
    const [, key, value] = item || more || [];
    if (!key) return void errors.push(`${at}: cannot read this line: ${line.trim()}`);
    if (item) entries.push({ line: n, fields: {} });
    if (!KEYS.includes(key)) return void errors.push(`${at}: unknown key ${key} (an entry has ${KEYS.join(", ")})`);
    entries.at(-1).fields[key] = unquote(value).trim();
  });
  const active = [];
  const expired = [];
  for (const { line, fields } of entries) {
    const at = `${IGNORE_FILE}:${line}`;
    const { id, reason, until } = fields;
    if (!id) errors.push(`${at}: entry has no id`);
    else if (!/^[A-Z][A-Z0-9]*-[\w.-]+$/.test(id)) errors.push(`${at}: ${id} is not an advisory id (GHSA-…, PYSEC-…, CVE-…)`);
    else if (!reason) errors.push(`${at}: ${id} has no reason`);
    else if (!until || !isDate(until)) errors.push(`${at}: ${id} has no valid until date (YYYY-MM-DD): ${until ?? "none"}`);
    else (until < today ? expired : active).push({ id, reason, until, line });
  }
  const lineOf = (e) => Number(e.split(":")[1]);
  errors.sort((a, b) => lineOf(a) - lineOf(b));
  return { active: errors.length ? [] : active, expired, errors };
}

// What a change makes it audit: the folder of each changed lock file, and each Python project
// whose pyproject.toml or requirements or lock file changed. A change to the ignore file or to
// this script audits everything, so its PR shows what the change lets through or stops.
export function targets(changed, exists, all = { npm: [], pip: [] }) {
  if (changed.some((f) => f === IGNORE_FILE || f === "scripts/audit-deps.mjs")) return all;
  const npm = new Set();
  const pip = new Set();
  for (const f of changed) {
    const dir = dirname(f);
    const name = basename(f);
    if (name === "package-lock.json" && exists(f)) npm.add(dir);
    if ((name === "pyproject.toml" || /^requirements.*\.txt$/.test(name) || name === "uv.lock") && exists(join(dir, "pyproject.toml"))) pip.add(dir);
  }
  return { npm: [...npm].sort(), pip: [...pip].sort() };
}

// `npm audit --json`: the advisories are the objects in each vulnerability's `via`; a string
// there names a package that only depends on a vulnerable one, listed under its own name.
export function npmFindings(report) {
  if (report.error) throw new Error(`${report.error.code ?? "error"}: ${report.error.summary ?? JSON.stringify(report.error)}`);
  const seen = new Map();
  for (const v of Object.values(report.vulnerabilities ?? {})) {
    for (const via of v.via ?? []) {
      if (typeof via !== "object" || !["high", "critical"].includes(via.severity)) continue;
      const id = String(via.url ?? via.source).split("/").pop();
      if (!seen.has(id)) seen.set(id, { id, aliases: [], pkg: via.name, severity: via.severity, title: via.title });
    }
  }
  return [...seen.values()];
}

// `pip-audit -f json`: every vulnerability of every dependency; a dependency it skipped (our own
// kit, not on PyPI) has no `vulns`.
export function pipFindings(report) {
  return (report.dependencies ?? []).flatMap((d) =>
    (d.vulns ?? []).map((v) => ({
      id: v.id,
      aliases: v.aliases ?? [],
      pkg: `${d.name} ${d.version}`,
      severity: "any",
      title: String(v.description ?? "").split("\n")[0].slice(0, 120),
    })),
  );
}

export function judge(findings, active) {
  const fail = [];
  const ignored = [];
  for (const finding of findings) {
    const ids = [finding.id, ...finding.aliases];
    const entry = active.find((e) => ids.includes(e.id));
    if (entry) ignored.push({ finding, entry });
    else fail.push(finding);
  }
  return { fail, ignored };
}

const TOOLS = {
  npm: { cmd: "npm", args: ["audit", "--json", "--package-lock-only"], read: npmFindings, label: "npm audit" },
  pip: { cmd: "pip-audit", args: ["-f", "json", "--progress-spinner", "off", "."], read: pipFindings, label: "pip-audit" },
};

const defaultIo = {
  log: (s) => console.log(s),
  today: () => new Date().toISOString().slice(0, 10),
  readIgnore: () => (existsSync(join(ROOT, IGNORE_FILE)) ? readFileSync(join(ROOT, IGNORE_FILE), "utf8") : null),
  exists: (p) => existsSync(join(ROOT, p)),
  tracked: () => spawnSync("git", ["ls-files", "*package-lock.json", "*pyproject.toml"], { cwd: ROOT, encoding: "utf8" }).stdout.split("\n").filter(Boolean),
  run: (cmd, args, cwd) => spawnSync(cmd, args, { cwd: join(ROOT, cwd ?? "."), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }),
};

const everything = (io) => {
  const files = io.tracked();
  const of = (name) => files.filter((f) => basename(f) === name).map(dirname).sort();
  return { npm: of("package-lock.json"), pip: of("pyproject.toml") };
};

const USAGE = "usage: audit-deps (--all | --base REF) [--list]";

export function main(argv, io = defaultIo) {
  const all = argv.includes("--all");
  const list = argv.includes("--list");
  const b = argv.indexOf("--base");
  const base = b >= 0 ? argv[b + 1] : undefined;
  if (all === (b >= 0) || (b >= 0 && !base) || argv.some((a, i) => a.startsWith("--") && !["--all", "--list", "--base"].includes(a) && i !== b + 1)) {
    io.log(USAGE);
    return 2;
  }
  let todo;
  if (all) todo = everything(io);
  else {
    const diff = io.run("git", ["diff", "--name-only", base, "HEAD"]);
    if (diff.status !== 0) {
      io.log(`FAIL audit: git diff ${base} failed: ${diff.stderr ?? ""}`.trim());
      return 1;
    }
    const changed = diff.stdout.split("\n").filter(Boolean);
    const needsAll = changed.some((f) => f === IGNORE_FILE || f === "scripts/audit-deps.mjs");
    todo = targets(changed, io.exists, needsAll ? everything(io) : undefined);
  }
  if (list) {
    io.log(`npm=${todo.npm.join(" ")}`);
    io.log(`pip=${todo.pip.join(" ")}`);
    return 0;
  }
  if (!todo.npm.length && !todo.pip.length) {
    io.log("audit: no lock file or Python project changed; nothing to audit (the weekly run audits them all).");
    return 0;
  }

  const { active, expired, errors } = parseIgnore(io.readIgnore(), io.today());
  if (errors.length) {
    for (const e of errors) io.log(`FAIL ${e}`);
    io.log(`audit: ${IGNORE_FILE} is broken; fix it before anything is audited.`);
    return 1;
  }
  for (const e of expired) {
    io.log(`::warning file=${IGNORE_FILE},line=${e.line}::${e.id} ended on ${e.until}; it ignores nothing now. Remove the entry, or renew it with a new reason and date.`);
  }

  let failed = 0;
  for (const kind of ["npm", "pip"]) {
    const tool = TOOLS[kind];
    for (const dir of todo[kind]) {
      const res = io.run(tool.cmd, tool.args, dir);
      let findings;
      try {
        findings = tool.read(JSON.parse(res.stdout));
      } catch (err) {
        const why = err instanceof SyntaxError ? (res.stderr ?? "").trim().split("\n")[0] : err.message;
        io.log(`FAIL audit ${dir}: ${tool.label} gave no report${why ? `: ${why}` : ""}`);
        failed++;
        continue;
      }
      const { fail, ignored } = judge(findings, active);
      for (const { finding, entry } of ignored) io.log(`ignored ${dir}: ${finding.id} until ${entry.until}: ${entry.reason}`);
      for (const f of fail) io.log(`FAIL audit ${dir}: ${f.id} (${f.severity}) ${f.pkg}: ${f.title}`);
      if (!fail.length) io.log(`ok ${dir} (${tool.label})`);
      failed += fail.length;
    }
  }
  if (failed) {
    io.log(`audit: ${failed} finding(s). Update the dependency, or add the advisory to ${IGNORE_FILE} with a reason and an end date.`);
    return 1;
  }
  io.log("audit: no known hole that is not ignored.");
  return 0;
}

// Through a symlinked checkout too: import.meta.url is the real path, argv[1] the link's.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) process.exit(main(process.argv.slice(2)));
