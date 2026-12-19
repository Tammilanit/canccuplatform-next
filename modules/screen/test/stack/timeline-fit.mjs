// The coming hours keep their words apart (#785): no two hour times on the axis touch, and no
// block's label leaves the room the server gave it, in every theme (player/src/timeline-fit.ts, timeline.css). A
// theme's font changes how wide a time is, so the check runs on the page, as drawn. No label is
// cut (#981): where the line would cut one, the box shows the day schedule, whose rows are whole.

/** The indexes of the boxes (left-to-right) that touch the one before them. */
export function touchingNext(boxes, gap = 1) {
  const sorted = [...boxes].sort((a, b) => a.left - b.left);
  return sorted.flatMap((b, i) => (i > 0 && b.left < sorted[i - 1].right + gap ? [i] : []));
}

/** The names of the labels whose text is wider or taller than their room, by a pixel. */
export function outsideBlock(pairs) {
  return pairs.flatMap(({ name, block, text }) =>
    text.left < block.left - 1 ||
    text.right > block.right + 1 ||
    text.top < block.top - 1 ||
    text.bottom > block.bottom + 1
      ? [name]
      : [],
  );
}

/**
 * Run on a page whose hero holds the coming hours (handed.mjs, `withComingHours`), so the line is
 * there at any hour: a page without it fails, since a check that passes without looking proves
 * nothing. A shot that is for one form (`line` or `list`) fails on the other.
 */
export async function timelineFits(page, form) {
  // Attached, not visible: a tick is 0 px wide and its time runs out of it (timeline.css), so
  // Playwright never counts it as visible.
  await page
    .waitForSelector(".lanstage-widget--agenda_timeline .lanstage-widget__tick", {
      state: "attached",
    })
    .catch(() => {
      throw new Error("the coming hours never showed: nothing was checked");
    });
  // The axis is fitted to the face it is drawn in: a theme's face that arrives after the first fit
  // (Synthwave's wide digits, at hours like "01:00") is refitted on the player's next pass
  // (timeline-fit.ts, fit.ts). The check waits up to 5 s for that pass; times that still touch fail.
  await page
    .waitForFunction(
      () => {
        const ticks = [...document.querySelectorAll(".lanstage-widget--agenda_timeline .lanstage-widget__tick")]; // prettier-ignore
        const gap = 0.3 * parseFloat(getComputedStyle(ticks[0] ?? document.body).fontSize);
        const boxes = ticks
          .filter((t) => getComputedStyle(t).visibility !== "hidden")
          .map((t) => {
            const range = document.createRange();
            range.selectNodeContents(t);
            return range.getBoundingClientRect();
          });
        return boxes.every((b, i) => i === 0 || b.left >= boxes[i - 1].right + gap);
      },
      undefined,
      { timeout: 5_000, polling: 250 },
    )
    .catch(() => {});
  const found = await page.evaluate(() => {
    const widget = document.querySelector(".lanstage-widget--agenda_timeline");
    if (widget === null) return null;
    const size = parseFloat(
      getComputedStyle(widget.querySelector(".lanstage-widget__tick")).fontSize,
    );
    const rect = (r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    const shown = (e) => getComputedStyle(e).display !== "none";
    // Cut by its own box: a clamp's hidden lines (whole lines, so more than half a letter's
    // height), or an ellipsis.
    const cutOff = (e) =>
      e.scrollHeight > e.clientHeight + parseFloat(getComputedStyle(e).fontSize) / 2 ||
      e.scrollWidth > e.clientWidth + 1;
    const nameOf = (e) => e.querySelector(".lanstage-widget__name")?.textContent ?? "";
    if (widget.dataset.form === "list") {
      const box = widget.getBoundingClientRect();
      const outside = (e) => {
        const r = e.getBoundingClientRect();
        return r.left < box.left - 1 || r.right > box.right + 1 || r.bottom > box.bottom + 1;
      };
      const rows = [...widget.querySelectorAll(".lanstage-widget__slot")].filter(shown);
      if (rows.length === 0)
        return { form: "list", times: [], pairs: [], cut: ["no row at all"], size };
      const cut = rows.filter((row) => [row, ...row.querySelectorAll("*")].filter(shown).some((e) => cutOff(e) || outside(e))); // prettier-ignore
      return { form: "list", times: [], pairs: [], cut: cut.map(nameOf), size };
    }
    const cut = [...widget.querySelectorAll(".lanstage-widget__span")]
      .filter(
        (span) =>
          shown(span) &&
          [...span.querySelectorAll(".lanstage-widget__name, .lanstage-widget__range")]
            .filter(shown)
            .some(cutOff),
      ) // prettier-ignore
      .map(nameOf);
    const times = [...widget.querySelectorAll(".lanstage-widget__tick")]
      .filter((t) => getComputedStyle(t).visibility !== "hidden")
      .map((t) => {
        const range = document.createRange();
        range.selectNodeContents(t);
        return rect(range.getBoundingClientRect());
      });
    const spans = [...widget.querySelectorAll(".lanstage-widget__span")];
    const pairs = spans.flatMap((span) => {
      // The label's room is its own box (label_col, label_cols), which may run past a short block.
      if (getComputedStyle(span).display === "none") return [];
      // The text as drawn, not the box a clamp or an overflow cuts: a line past the edge shows.
      const text = [...span.querySelectorAll(".lanstage-widget__name, .lanstage-widget__range")]
        // A part a small box hides draws nothing, and has no place to be inside.
        .filter((e) => getComputedStyle(e).display !== "none")
        .map((e) => {
          const range = document.createRange();
          range.selectNodeContents(e);
          const r = range.getBoundingClientRect();
          // A clamped name keeps its hidden lines out of its own box (overflow: hidden).
          const own = e.getBoundingClientRect();
          return {
            left: r.left,
            right: r.right,
            top: Math.max(r.top, own.top),
            bottom: Math.min(r.bottom, own.bottom),
          };
        });
      const name = span.querySelector(".lanstage-widget__name")?.textContent ?? "";
      return text.map((t) => ({ name, block: rect(span.getBoundingClientRect()), text: t }));
    });
    return { form: "line", times, pairs, cut, size };
  });
  if (found === null) throw new Error("the coming hours left the page before they were checked");
  if (form !== undefined && found.form !== form)
    throw new Error(`the coming hours' box shows the ${found.form}, not the ${form}`);
  if (found.form === "list") {
    if (found.cut.length > 0)
      throw new Error(`the coming hours' schedule cuts a row: ${found.cut.join(", ")}`);
    return;
  }
  if (found.cut.length > 0)
    throw new Error(`the coming hours' line cuts a label: ${found.cut.join(", ")}`);
  if (found.times.length > 0 && touchingNext(found.times, found.size * 0.3).length > 0)
    throw new Error("the coming hours' times on the axis run into each other");
  const out = outsideBlock(found.pairs);
  if (out.length > 0) throw new Error(`the coming hours' label leaves its room: ${out.join(", ")}`);
}
