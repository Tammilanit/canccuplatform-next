// The layout guard's expected failures (#1007; the PO, 2026-12-08): a shipped theme that breaks a
// rule because of something an open issue fixes in the system is not patched here; its entry says
// which issue, and goes once that issue merges. A full run fails on an entry a theme no longer
// needs, so a fixed rule cannot stay hidden behind it.

/**
 * Each entry: the themes, the rule (`check`), the boxes (a RegExp on the region id) and views
 * (a RegExp on the view) it covers, the issue that fixes it and what breaks; `strict: false` for
 * one that shows only at some hours of the run.
 */
const ENTRIES = [
  {
    // Only while the next item is over an hour away and its name takes two lines: the run of show
    // is placed around the hour the run starts (day.mjs), so `strict: false` keeps a run at another
    // hour from asking for the entry to go.
    themes: ["synthwave"],
    check: "padding",
    box: /^hero$/,
    view: /^dashboard-claim-overlay$/,
    strict: false,
    issue: "the PR's Follow-up",
    why: "the hero the Match called bar shortens holds a two-line name and an hours-long count only to its edge",
  },
  {
    // Quarantined (AGENTS.md, Run and test): it failed once at random and passed on the rerun.
    themes: ["arcade"],
    check: "cut",
    box: /^right_now$/,
    view: /^fit-preset-board-90-nick$/,
    size: [[2560, 1440]],
    strict: false,
    issue: "#1188",
    why: "the 90-row board with the 32-character nick sometimes measures two cut names at 2560 × 1440",
  },
]; // prettier-ignore

/** One entry per theme, so a full run names each theme that no longer needs its entry. */
export const EXPECTED = ENTRIES.flatMap(({ themes, ...e }) =>
  themes.map((theme) => ({ ...e, theme })),
);

const matches = (rule, value) => (rule instanceof RegExp ? rule.test(value) : rule === value);

/** The problems of one view no entry covers (`open`), and the entries that covered one (`hit`). */
export function expectedOf(theme, size, view, problems) {
  const hit = new Set();
  const open = problems.filter((p) => {
    const e = EXPECTED.find(
      (x) =>
        x.theme === theme &&
        matches(x.check, p.check) &&
        (x.box ?? /./).test(p.box) &&
        (x.view ?? /./).test(view) &&
        (x.size ?? [size]).some((z) => z[0] === size[0] && z[1] === size[1]),
    );
    if (e === undefined) return true;
    hit.add(e);
    return false;
  });
  return { open, hit: [...hit] };
}
