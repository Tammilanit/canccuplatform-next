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
]; // prettier-ignore

/** One entry per theme, so a full run names each theme that no longer needs its entry. */
export const EXPECTED = ENTRIES.flatMap(({ themes, ...e }) =>
  themes.map((theme) => ({ ...e, theme })),
);

const matches = (rule, value) => (rule instanceof RegExp ? rule.test(value) : rule === value);

/** Whether entry `x` may cover what `view` of `theme` at `size` shows. */
const covers = (x, theme, size, view) =>
  x.theme === theme &&
  (x.view ?? /./).test(view) &&
  (x.size ?? [size]).some((z) => z[0] === size[0] && z[1] === size[1]);

/** The entries that may cover a problem of `view` of `theme` at `size`. */
export const coveringOf = (theme, size, view, entries = EXPECTED) =>
  entries.filter((x) => covers(x, theme, size, view));

/**
 * The entries of a run of `themes` that no view needed (none in `seen`): each goes. Not one that a
 * view never judged (`unjudged`: its page did not open, or the view threw), which may be needed.
 */
export const unneeded = (themes, seen, unjudged, entries = EXPECTED) =>
  entries.filter(
    (e) => themes.includes(e.theme) && e.strict !== false && !seen.has(e) && !unjudged.has(e),
  );

/** The problems of one view no entry covers (`open`), and the entries that covered one (`hit`). */
export function expectedOf(theme, size, view, problems) {
  const hit = new Set();
  const open = problems.filter((p) => {
    const e = EXPECTED.find(
      (x) =>
        covers(x, theme, size, view) && matches(x.check, p.check) && (x.box ?? /./).test(p.box),
    );
    if (e === undefined) return true;
    hit.add(e);
    return false;
  });
  return { open, hit: [...hit] };
}
