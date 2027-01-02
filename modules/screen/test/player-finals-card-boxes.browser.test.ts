/**
 * Finals' news cards in the smaller main boxes (#1723): in a living zone a card takes One big,
 * but with `grow_for_showcase` off or a shape held it plays at the hero's size: Busy's (1280 × 540),
 * Six boxes' (640 × 450) and One big on its side (1080 × 720 of 1080 × 1920). Every kind with 8
 * and 12 teams, and with 16-character player names; never cut, never under 33 px
 * (finals-card-kit.ts). `FINALS_SHOTS=<dir>` also writes each as a PNG there.
 */
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { finalsCard } from "../src/compose/finals-card.js";
import type { FinalsRead } from "../src/compose/finals.js";
import { words } from "../src/compose/words.js";
import { claim, inBox, start, stop } from "./box-fill-kit.js";
import type { Box, State } from "./box-fill-kit.js";
import { entrancesDone } from "./player-browser.js";
import { SHOTS, THEMES, casesOf, expectWhole, look } from "./finals-card-kit.js";
import type { Case } from "./finals-card-kit.js";

const PORTRAIT = (JSON.parse(readFileSync(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as { portrait: State }).portrait; // prettier-ignore
type Shape = { box: Box; edit: (s: State) => void; size?: [number, number] };
type Region = { id: string; area: Record<string, number>; claim?: unknown; widgets?: unknown[] };

/** The hero of each shape, drawn in the fixtures' Pulse or Dashboard state. */
const BOXES: Record<string, Shape> = {
  busy: {
    box: "Pulse hero",
    // Busy's hero: 8 × 6 cells of 12 × 12 (layouts-living.ts).
    edit: (s) => {
      const hero = (s.regions as Region[]).find((r) => r.id === "hero") as Region;
      hero.area = { column: 1, row: 2, columns: 8, rows: 6 };
    },
  },
  six: { box: "Dashboard hero", edit: () => undefined },
  side: {
    box: "Pulse hero",
    size: [1080, 1920],
    // One big on its side: the portrait state, the claim moved to its hero, the rest empty.
    edit: (s) => {
      const held = (s.regions as Region[]).find((r) => r.id === "hero")?.claim;
      const p = structuredClone(PORTRAIT);
      for (const r of p.regions as Region[])
        if (r.id === "hero") r.claim = held;
        else if (["rail", "right_now"].includes(r.id)) Object.assign(r, { widgets: [], order: [], claim: null, idle_view: null }); // prettier-ignore
      Object.assign(s, { layout: p.layout, regions: p.regions });
    },
  },
};

/** 16-character names, as real players pick them: the longest a row must hold. */
const LONG = ["RoihuJaLiekki_88", "NorthernLights42", "KaamosKettu_2026"];
const long = (c: Case): Case => {
  const read = structuredClone(c[2]) as FinalsRead;
  read.teams = read.teams.map((t) => ({ ...t, players: LONG }));
  return [c[0], `${c[1]} long names`, read, c[3]];
};

const CASES: Case[] = [...casesOf(["eight", "twelve"]), ...casesOf(["eight"]).filter((c) => c[0] !== "open").map(long)]; // prettier-ignore

const browser = await start();

describe.skipIf(browser === undefined)("Finals' news cards in the smaller main boxes", () => {
  beforeAll(async () => {
    if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
  });
  afterAll(stop);

  const cases = Object.keys(BOXES).flatMap((b) => CASES.map((c) => [b, ...c] as const));
  it.each(cases)(
    "%s hero: %s card, %s",
    async (b, kind, format, read, content) => {
      const shape = BOXES[b] as Shape;
      const view = finalsCard(read, content, words("en"));
      expect(view, `${kind} ${format}`).not.toBeNull();
      const drawn = await inBox(
        shape.box,
        { claim: claim("hero", "finals_card", { ...content, ...view }) },
        async (page) => {
          await entrancesDone(page);
          if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/card-${b}-${kind}-${format.replace(/ /g, "-")}.png` }); // prettier-ignore
          return look(page);
        },
        await (THEMES.default as () => Promise<string>)(),
        shape.edit,
        shape.size,
      );
      expectWhole(drawn, `${b} ${kind} ${format}`, view);
    },
    60_000,
  );
});
