// scripts/audit-deps (#1609): the ignore file's rules (a valid entry, one past its date, one
// without a reason), which files a change makes it audit, how it reads npm audit's and pip-audit's
// reports, and the whole run with the two tools stubbed. No network: the reports are recorded.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { judge, main, npmFindings, parseIgnore, pipFindings, targets } from "./audit-deps.mjs";

const TODAY = "2027-01-15";

test("ignore file: a valid entry applies through its end date", () => {
  const text = [
    "# a comment",
    "ignore:",
    "  - id: GHSA-aaaa-bbbb-cccc",
    '    reason: "Only the dev server, which never runs in an image"',
    "    until: 2027-01-15",
    "",
  ].join("\n");
  const { active, expired, errors } = parseIgnore(text, TODAY);
  assert.deepEqual(errors, []);
  assert.deepEqual(expired, []);
  assert.deepEqual(active, [{ id: "GHSA-aaaa-bbbb-cccc", reason: "Only the dev server, which never runs in an image", until: "2027-01-15", line: 3 }]);
});

test("ignore file: an entry past its date ignores nothing and is named", () => {
  const text = ["ignore:", "  - id: PYSEC-2026-1", "    reason: no fix yet", "    until: 2027-01-14"].join("\n");
  const { active, expired, errors } = parseIgnore(text, TODAY);
  assert.deepEqual(errors, []);
  assert.deepEqual(active, []);
  assert.deepEqual(expired.map((e) => e.id), ["PYSEC-2026-1"]);
});

test("ignore file: an entry without a reason ignores nothing and is an error", () => {
  const text = ["ignore:", "  - id: GHSA-aaaa-bbbb-cccc", "    until: 2027-06-01", "  - id: CVE-2026-1234", "    reason: '  '", "    until: 2027-06-01"].join("\n");
  const { active, errors } = parseIgnore(text, TODAY);
  assert.deepEqual(active, []);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /audit-ignore\.yaml:2: GHSA-aaaa-bbbb-cccc has no reason/);
  assert.match(errors[1], /audit-ignore\.yaml:4: CVE-2026-1234 has no reason/);
});

test("ignore file: no id, a bad date (a day or month out of range too), an unknown key or a line it cannot read are errors", () => {
  const text = [
    "ignore:",
    "  - reason: what",
    "    until: 2027-06-01",
    "  - id: GHSA-dddd-eeee-ffff",
    "    reason: why",
    "    until: next spring",
    "  - id: GHSA-gggg-hhhh-iiii",
    "    reason: why",
    "    until: 2027-02-30",
    "  - id: GHSA-jjjj-kkkk-llll",
    "    reason: why",
    "    until: 2027-06-01",
    "    owner: someone",
    "  - id: GHSA-mmmm-nnnn-oooo",
    "    reason: why",
    "    until: 2027-13-01",
    "stray text",
  ].join("\n");
  const { active, errors } = parseIgnore(text, TODAY);
  assert.deepEqual(active, []);
  assert.deepEqual(
    errors.map((e) => e.replace(/^audit-ignore\.yaml:(\d+): .*?(no id|until|unknown key|cannot read).*$/, "$1 $2")),
    ["2 no id", "4 until", "7 until", "13 unknown key", "14 until", "17 cannot read"],
  );
});

test("ignore file: an empty list and a missing file are fine", () => {
  assert.deepEqual(parseIgnore("ignore: []\n", TODAY), { active: [], expired: [], errors: [] });
  assert.deepEqual(parseIgnore(null, TODAY), { active: [], expired: [], errors: [] });
});

test("targets: changed lock files and Python projects, and everything when the ignore file changes", () => {
  const exists = (p) => !p.startsWith("modules/gone/");
  assert.deepEqual(targets(["docs/ci.md", "modules/screen/src/a.ts", "modules/screen/package.json"], exists), { npm: [], pip: [] });
  assert.deepEqual(
    targets(["modules/screen/package-lock.json", "modules/gone/package-lock.json", "modules/admin/pyproject.toml", "modules/bot/requirements-dev.txt", "packages/kit-py/uv.lock"], exists),
    { npm: ["modules/screen"], pip: ["modules/admin", "modules/bot", "packages/kit-py"] },
  );
  const all = { npm: ["modules/hello", "packages/ui"], pip: ["modules/admin"] };
  assert.deepEqual(targets(["audit-ignore.yaml"], exists, all), all);
  assert.deepEqual(targets(["scripts/audit-deps.mjs"], exists, all), all);
});

// npm audit --json (auditReportVersion 2): advisories are the objects in `via`; a string in `via`
// is a package that only depends on a vulnerable one, already listed under its own name.
const NPM = {
  auditReportVersion: 2,
  vulnerabilities: {
    vite: {
      name: "vite",
      severity: "critical",
      via: [
        { source: 1, name: "vite", title: "Network-exposed dev server permits remote code execution", url: "https://github.com/advisories/GHSA-p4f5-76q4-ffq7", severity: "critical" },
        { source: 2, name: "vite", title: "A moderate one", url: "https://github.com/advisories/GHSA-mmmm-mmmm-mmmm", severity: "moderate" },
      ],
    },
    vitest: { name: "vitest", severity: "critical", via: ["vite"] },
    minimatch: {
      name: "minimatch",
      severity: "high",
      via: [{ source: 3, name: "minimatch", title: "ReDoS", url: "https://github.com/advisories/GHSA-g3hv-75wg-m249", severity: "high" }],
    },
  },
};

test("npm: high and critical advisories only, once each", () => {
  assert.deepEqual(npmFindings(NPM), [
    { id: "GHSA-p4f5-76q4-ffq7", aliases: [], pkg: "vite", severity: "critical", title: "Network-exposed dev server permits remote code execution" },
    { id: "GHSA-g3hv-75wg-m249", aliases: [], pkg: "minimatch", severity: "high", title: "ReDoS" },
  ]);
  assert.deepEqual(npmFindings({ auditReportVersion: 2, vulnerabilities: {} }), []);
});

test("npm: an error report is thrown, not read as clean", () => {
  assert.throws(() => npmFindings({ error: { code: "ENOLOCK", summary: "This command requires an existing lockfile." } }), /ENOLOCK/);
});

// pip-audit -f json: no severity, so every finding counts, as in the weekly run.
const PIP = {
  dependencies: [
    { name: "jinja2", version: "3.1.2", vulns: [{ id: "PYSEC-2024-1", fix_versions: ["3.1.3"], aliases: ["GHSA-h5c8-rqwp-cp95", "CVE-2024-22195"], description: "XSS in xmlattr" }] },
    { name: "uvicorn", version: "0.38.0", vulns: [] },
    { name: "lanstage-kit", skip_reason: "Dependency not found on PyPI and could not be audited" },
  ],
  fixes: [],
};

test("pip: every vulnerability with its aliases", () => {
  assert.deepEqual(pipFindings(PIP), [
    { id: "PYSEC-2024-1", aliases: ["GHSA-h5c8-rqwp-cp95", "CVE-2024-22195"], pkg: "jinja2 3.1.2", severity: "any", title: "XSS in xmlattr" },
  ]);
});

test("judge: an active entry ignores its advisory by id or alias; an expired one does not", () => {
  const findings = [...npmFindings(NPM), ...pipFindings(PIP)];
  const active = [
    { id: "GHSA-p4f5-76q4-ffq7", reason: "dev server only", until: "2027-02-01" },
    { id: "CVE-2024-22195", reason: "templates are ours", until: "2027-02-01" },
  ];
  const { fail, ignored } = judge(findings, active);
  assert.deepEqual(fail.map((f) => f.id), ["GHSA-g3hv-75wg-m249"]);
  assert.deepEqual(ignored.map((i) => [i.finding.id, i.entry.id]), [["GHSA-p4f5-76q4-ffq7", "GHSA-p4f5-76q4-ffq7"], ["PYSEC-2024-1", "CVE-2024-22195"]]);
});

// The whole run, with git, npm and pip-audit stubbed: what it prints and its exit code.
function harness({ changed, reports, ignore = null, exists = () => true }) {
  const out = [];
  const calls = [];
  const io = {
    log: (s) => out.push(s),
    today: () => TODAY,
    readIgnore: () => ignore,
    exists,
    tracked: () => ["modules/hello/package-lock.json", "modules/admin/pyproject.toml"],
    run: (cmd, args, cwd) => {
      calls.push([cmd, cwd ?? "."].join(" "));
      if (cmd === "git") return { status: 0, stdout: changed.join("\n") + "\n" };
      const report = reports[`${cmd} ${cwd}`];
      if (report === undefined) return { status: 1, stdout: "", stderr: `no stub for ${cmd} ${cwd}` };
      return { status: 1, stdout: typeof report === "string" ? report : JSON.stringify(report) };
    },
  };
  return { io, out, calls };
}

test("main: a change with no dependency file audits nothing and runs no tool", () => {
  const h = harness({ changed: ["docs/ci.md"], reports: {} });
  assert.equal(main(["--base", "HEAD^1"], h.io), 0);
  assert.deepEqual(h.calls, ["git ."]);
  assert.match(h.out.join("\n"), /no lock file or Python project changed/);
});

test("main: --list prints the targets for the workflow's outputs", () => {
  const h = harness({ changed: ["modules/hello/package-lock.json", "modules/admin/pyproject.toml"], reports: {} });
  assert.equal(main(["--base", "HEAD^1", "--list"], h.io), 0);
  assert.deepEqual(h.out, ["npm=modules/hello", "pip=modules/admin"]);
});

test("main: a lock file with a known hole fails; the ignore lets it through", () => {
  const reports = { "npm modules/hello": NPM };
  const red = harness({ changed: ["modules/hello/package-lock.json"], reports });
  assert.equal(main(["--base", "HEAD^1"], red.io), 1);
  assert.match(red.out.join("\n"), /FAIL audit modules\/hello: GHSA-p4f5-76q4-ffq7 \(critical\) vite: Network-exposed/);
  assert.match(red.out.join("\n"), /FAIL audit modules\/hello: GHSA-g3hv-75wg-m249 \(high\) minimatch: ReDoS/);

  const ignore = ["ignore:", "  - id: GHSA-p4f5-76q4-ffq7", "    reason: dev server only", "    until: 2027-02-01", "  - id: GHSA-g3hv-75wg-m249", "    reason: build-time glob only", "    until: 2027-02-01"].join("\n");
  const green = harness({ changed: ["modules/hello/package-lock.json"], reports, ignore });
  assert.equal(main(["--base", "HEAD^1"], green.io), 0);
  assert.match(green.out.join("\n"), /ignored modules\/hello: GHSA-p4f5-76q4-ffq7 until 2027-02-01: dev server only/);
  assert.doesNotMatch(green.out.join("\n"), /FAIL/);
});

test("main: an expired entry warns and its advisory fails again", () => {
  const ignore = ["ignore:", "  - id: GHSA-p4f5-76q4-ffq7", "    reason: dev server only", "    until: 2027-01-01"].join("\n");
  const h = harness({ changed: ["modules/hello/package-lock.json"], reports: { "npm modules/hello": { auditReportVersion: 2, vulnerabilities: { vite: NPM.vulnerabilities.vite } } }, ignore });
  assert.equal(main(["--base", "HEAD^1"], h.io), 1);
  assert.match(h.out.join("\n"), /::warning file=audit-ignore\.yaml,line=2::GHSA-p4f5-76q4-ffq7 ended on 2027-01-01/);
  assert.match(h.out.join("\n"), /FAIL audit modules\/hello: GHSA-p4f5-76q4-ffq7/);
});

test("main: a broken ignore file fails before any audit", () => {
  const h = harness({ changed: ["modules/hello/package-lock.json"], reports: { "npm modules/hello": { auditReportVersion: 2, vulnerabilities: {} } }, ignore: "ignore:\n  - id: GHSA-x\n    until: 2027-06-01\n" });
  assert.equal(main(["--base", "HEAD^1"], h.io), 1);
  assert.match(h.out.join("\n"), /FAIL audit-ignore\.yaml:2: GHSA-x has no reason/);
  assert.deepEqual(h.calls, ["git ."]);
});

test("main: Python findings fail; a tool that gives no report fails", () => {
  const h = harness({ changed: ["modules/admin/pyproject.toml", "modules/hello/package-lock.json"], reports: { "pip-audit modules/admin": PIP, "npm modules/hello": "npm ERR! network" } });
  assert.equal(main(["--base", "HEAD^1"], h.io), 1);
  const text = h.out.join("\n");
  assert.match(text, /FAIL audit modules\/admin: PYSEC-2024-1 \(any\) jinja2 3\.1\.2: XSS in xmlattr/);
  assert.match(text, /FAIL audit modules\/hello: npm audit gave no report/);
});

test("main: --all audits every tracked lock file and Python project", () => {
  const h = harness({ changed: [], reports: { "npm modules/hello": { auditReportVersion: 2, vulnerabilities: {} }, "pip-audit modules/admin": { dependencies: [], fixes: [] } } });
  assert.equal(main(["--all"], h.io), 0);
  assert.deepEqual(h.calls, ["npm modules/hello", "pip-audit modules/admin"]);
  assert.match(h.out.join("\n"), /ok modules\/hello/);
});

test("main: wrong usage is exit 2", () => {
  const h = harness({ changed: [], reports: {} });
  assert.equal(main([], h.io), 2);
  assert.equal(main(["--base"], h.io), 2);
});
