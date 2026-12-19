/// <reference lib="dom" />
/**
 * Sparse lists fill their box too (#980): one or two games playing, one or two top games, one or
 * two voice rooms, in every box they land in, a grown one too (the PO's live screen: one game in a
 * 1280 × 450 box, its row at the top and the rest empty). The rows share the box and grow with
 * the room, as player-box-fill's widgets do; a full list keeps its rows (player-pool-boxes). Since
 * #1030 they grow by whole steps of the type scale (title, a lone count at number, at display in the large hero).
 */
import { afterAll, describe, expect, it } from "vitest";
import { filled, poolEntry, start, stop } from "./box-fill-kit.js";
import type { Box } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

const BOXES: Box[] = ["Pulse hero", "Pulse rail", "Dashboard box", "Dashboard grown box"];
const CASES = ["now_playing", "top_games", "voice_rooms"].flatMap((type) =>
  [1, 2].flatMap((rows) => BOXES.map((box) => [type, rows, box] as const)),
);

describe.skipIf(browser === undefined)("a sparse list in its box", { timeout: 300_000 }, () => {
  it.each(CASES)("fills the box with %s's %i rows in the %s", async (type, rows, box) => {
    const f = await filled(box, { entry: poolEntry(type, rows) });
    // #1030 (the PO, 2026-12-09): a list of one or two rows keeps the type scale's fixed sizes,
    // so up to 40 % of its box may stay empty down it; every other box keeps #980's 25 %.
    expect(f.emptyDown, "the widest empty band down").toBeLessThanOrEqual(0.4);
    expect(f.emptyAcross, "the widest empty band across").toBeLessThanOrEqual(0.4);
    expect(f.problems, "the screen's text, as the screen shots judge it").toEqual([]);
    // Grown with the room: the rows' names larger than a full list's 40 px rows (widgets.md).
    const names = f.parts.filter((p) => p.classes.includes("lanstage-widget__name"));
    expect(Math.min(...names.map((p) => p.size)) / f.unit).toBeGreaterThanOrEqual(5);
    // A lone row's count reads as a stat: the number step, the display step in the large hero.
    const counts = f.parts.filter((p) => p.classes.includes("lanstage-widget__meta"));
    if (rows === 1) expect((counts[0]?.size ?? 0) / f.unit).toBeCloseTo(box === "Pulse hero" ? 16 : 8, 1); // prettier-ignore
  });
});
