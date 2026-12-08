// The layout guard's expected failures (#1007; the PO, 2026-12-08): a shipped theme that breaks a
// rule because of something an open issue fixes in the system is not patched here; its entry says
// which issue, and goes once that issue merges. A full run fails on an entry a theme no longer
// needs, so a fixed rule cannot stay hidden behind it.

const ALL = [
  "terminal",
  "level-up",
  "esports",
  "arcade",
  "synthwave",
  "cozy-lan",
  "daylight",
  "default",
];

/**
 * Each entry: the themes, the rule (`check`), the boxes (a RegExp on the region id) and views
 * (a RegExp on the view) it covers, the issue that fixes it and what breaks; `strict: false` for
 * one that shows only at some hours of the run.
 */
const ENTRIES = [
  {
    themes: ["level-up", "esports", "arcade", "synthwave"],
    check: "headings",
    issue: "#1006",
    why: "the boxes' headings are two classes, which these themes draw in two fonts or sizes",
  },
  {
    themes: ALL,
    check: "cut",
    box: /^top_games$/,
    view: /long-names/,
    issue: "#1006",
    why: "Top games cuts a long name with no …",
  },
  {
    themes: ["daylight"],
    check: "cut",
    box: /^top_games$/,
    view: /^dashboard-graphs$/,
    issue: "#1006",
    why: "Top games with each game's peak cuts a short name beside its numbers, with no …",
  },
  {
    themes: ["level-up"],
    check: "padding",
    box: /^header/,
    issue: "#1006",
    why: "the header's logo runs to its box's edge",
  },
  {
    // Arcade's title steps down with the player's fit, and fits (#1007).
    themes: ALL.filter((t) => t !== "arcade"),
    check: /^(cut|padding)$/,
    box: /^rail$/,
    view: /^portrait-claim-rail$/,
    issue: "the PR's Follow-up",
    why: "an announcement in the portrait rail is taller than its box at the title's readability floor",
  },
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
        (x.view ?? /./).test(view),
    );
    if (e === undefined) return true;
    hit.add(e);
    return false;
  });
  return { open, hit: [...hit] };
}
