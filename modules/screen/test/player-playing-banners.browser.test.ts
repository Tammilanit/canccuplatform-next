/// <reference lib="dom" />
/**
 * Playing now as banner rows (#1088; frames r3-10a, r2-10b, r2-10c and r2-10d in
 * docs/design/screen-redesign/): each game a banner no lower than the frames' floor (112 px in a
 * hero, 92 px in a box, at 1920 × 1080), sorted by players; the games that do not fit fold into
 * one last row, "+N more games" with the players they hold.
 */
import { layoutProblems } from "@lanstage/ui/layout-guard.js";
import type { LayoutProblem } from "@lanstage/ui/layout-guard.js";
import { afterAll, describe, expect, it } from "vitest";
import type { Box } from "./box-fill-kit.js";
import { inBox, poolEntry, start, stop } from "./box-fill-kit.js";
import { readFile } from "node:fs/promises";
import { synthwaveCss, tick } from "./player-browser.js";

const browser = await start();
afterAll(stop);

interface Drawn {
  rows: { name: string; height: number; players: number; cut: boolean; size: number }[];
  hidden: number[];
  hiddenNames: string[];
  more: { name: string; meta: string; folded: string } | null;
  /** The folded line past a box that clips it (2 px of slack), or its own text cut. */
  foldedCut: boolean;
  over: boolean;
}

const drawn = (box: Box, games: number, css = ""): Promise<Drawn> =>
  inBox(
    box,
    { entry: poolEntry("now_playing", games) },
    (page) =>
      page.evaluate(() => {
        const el = document.querySelector<HTMLElement>(".lanstage-widget--now_playing");
        if (el === null) throw new Error("no Playing now");
        const count = (row: Element) =>
          parseFloat(row.querySelector(".lanstage-widget__meta")?.textContent ?? "") || 0;
        const games = [...el.querySelectorAll<HTMLElement>(".lanstage-widget__row:not(.lanstage-widget__row--others)")]; // prettier-ignore
        const shown = games.filter((r) => r.getClientRects().length > 0);
        const more = el.querySelector<HTMLElement>(".lanstage-widget__row--others");
        const visible = more !== null && more.getClientRects().length > 0;
        const line = more?.querySelector<HTMLElement>(".lanstage-widget__folded:not([hidden])");
        // As test/stack/readability.mjs judges it: the line's box inside each ancestor that clips.
        const clippedBy = (e: HTMLElement) => {
          const r = e.getBoundingClientRect();
          for (let n = e.parentElement; n; n = n.parentElement) {
            if (getComputedStyle(n).overflow === "visible") continue;
            const c = n.getBoundingClientRect();
            if (r.left < c.left - 2 || r.right > c.right + 2) return true;
            if (r.top < c.top - 2 || r.bottom > c.bottom + 2) return true;
          }
          if (e.scrollWidth > e.clientWidth + 1) return true;
          // Its letters' ink against its own clip (readability's inkCut), with a tenth of a letter
          // to spare: at the edge in this face, CI's Synthwave cut a comma's foot by a pixel.
          const style = getComputedStyle(e);
          const spare = 0.1 * parseFloat(style.fontSize);
          const room = style.overflowY === "clip" ? parseFloat(style.overflowClipMargin) || 0 : 0;
          const own = e.getBoundingClientRect();
          const pen = document.createElement("canvas").getContext("2d");
          if (pen === null || style.overflowY === "visible") return false;
          pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const m = pen.measureText(e.textContent.trim());
          const range = document.createRange();
          range.selectNodeContents(e);
          return [...range.getClientRects()].some((l) => {
            const baseline = l.bottom - m.fontBoundingBoxDescent;
            return (
              baseline - m.actualBoundingBoxAscent < own.top - room + spare ||
              baseline + m.actualBoundingBoxDescent > own.bottom + room - spare
            );
          });
        };
        return {
          rows: shown.map((r) => {
            const name = r.querySelector<HTMLElement>(".lanstage-widget__name");
            return {
              name: name?.textContent ?? "",
              height: r.getBoundingClientRect().height,
              players: count(r),
              cut: name !== null && name.scrollWidth > name.clientWidth + 1,
              size: name === null ? 0 : parseFloat(getComputedStyle(name).fontSize),
            };
          }),
          hidden: games.filter((r) => r.getClientRects().length === 0).map(count),
          hiddenNames: games.filter((r) => r.getClientRects().length === 0).map((r) => r.querySelector(".lanstage-widget__name")?.textContent ?? ""), // prettier-ignore
          more: visible
            ? {
                name: more.querySelector(".lanstage-widget__name")?.textContent ?? "",
                meta: more.querySelector(".lanstage-widget__meta")?.textContent ?? "",
                folded: more.querySelector<HTMLElement>(".lanstage-widget__folded:not([hidden])")?.textContent ?? "", // prettier-ignore
              }
            : null,
          over: el.scrollHeight > el.clientHeight + 1,
          foldedCut: line != null && clippedBy(line),
        };
      }),
    css,
  );

describe.skipIf(browser === undefined)("Playing now as banners", { timeout: 120_000 }, () => {
  it.each([
    ["Pulse hero", 5, 5, 112],
    ["Pulse hero", 8, 5, 112],
    ["Dashboard box", 8, 2, 92],
    ["Pulse rail", 8, 3, 92],
  ] as const)("%s with %i games: %i banners at the floor or taller, the rest folded", async (box, games, rows, floor) => {
    const d = await drawn(box, games);
    expect(d.over, "the box holds its rows").toBe(false);
    expect(d.rows.map((r) => r.players), "sorted by players").toEqual([...d.rows.map((r) => r.players)].sort((a, b) => b - a)); // prettier-ignore
    expect(d.rows.length, "banners shown").toBe(rows);
    for (const r of d.rows) {
      expect(r.height, `${r.name}: the banner's floor`).toBeGreaterThanOrEqual(floor - 1);
      expect(r.cut, `${r.name}: never cut`).toBe(false);
    }
    if (d.hidden.length === 0) expect(d.more).toBeNull();
    else {
      expect(d.more?.name).toBe(`+${String(d.hidden.length)} more games`);
      const players = d.hidden.reduce((a, b) => a + b, 0);
      expect(d.more?.meta).toBe(`${String(players)} playing`);
    }
  }); // prettier-ignore

  // The lead's plan-vs-build check (frame r2-10b): eight games drew all five banners' names and
  // counts small; the frame keeps them at five games' size and names the folded games.
  it("8 games in the Pulse hero fold before they shrink, and the folded line names them", async () => {
    const five = await drawn("Pulse hero", 5);
    const eight = await drawn("Pulse hero", 8);
    expect(eight.rows.map((r) => r.size)).toEqual(five.rows.map((r) => r.size));
    expect(eight.more?.name).toBe(`+${String(eight.hidden.length)} more games`);
    // As many whole names as the line holds, the rest in "…".
    const whole = eight.hiddenNames.map((_, i) => eight.hiddenNames.slice(0, i + 1).join(", "));
    const lines = whole.map((w, i) => (i < whole.length - 1 ? `${w} …` : w));
    expect(lines).toContain(eight.more?.folded);
  });

  // CI's readability check (#1088): in Synthwave the folded line ran past the box around it; it
  // holds as many whole names as fit, the rest in "…", never one cut mid-glyph.
  it("8 games in the Pulse hero in Synthwave: the folded line fits by whole names", async () => {
    const d = await drawn("Pulse hero", 8, await synthwaveCss());
    expect(d.more?.name).toBe(`+${String(d.hidden.length)} more games`);
    expect(d.foldedCut).toBe(false);
    const whole = d.hiddenNames.map((_, i) => d.hiddenNames.slice(0, i + 1).join(", "));
    expect([...whole.slice(0, -1).map((w) => `${w} …`), whole.at(-1)]).toContain(d.more?.folded);
  });

  // The review of #1088: the folded line was measured once, in the face loaded then, so a wider
  // face that came later ran its names past the line, clipped mid-name with no "…".
  it("fits the folded line again when a wider web font arrives late", async () => {
    const wide = await readFile(new URL("../../theming/fonts/press-jersey/press-start-2p-400.woff2", import.meta.url)); // prettier-ignore
    const line = () =>
      document.querySelector<HTMLElement>(".lanstage-widget__folded:not([hidden])")?.textContent ?? ""; // prettier-ignore
    const d = await inBox(
      "Pulse hero",
      { entry: poolEntry("now_playing", 8) },
      async (page) => {
        const before = await page.evaluate(line);
        // As a theme's face arrives: its sheet's @font-face, loaded once the line asks for it.
        await page.evaluate(async (b64) => {
          const sheet = document.createElement("style");
          sheet.textContent = `@font-face{font-family:"t-late";src:url(data:font/woff2;base64,${b64})}`;
          document.head.append(sheet);
          await document.fonts.load('16px "t-late"');
        }, wide.toString("base64"));
        await page.waitForTimeout(100);
        await tick(page, 1000);
        const cut = await page.evaluate(() => {
          const el = document.querySelector<HTMLElement>(".lanstage-widget__folded:not([hidden])");
          return el !== null && el.scrollWidth > el.clientWidth + 1;
        });
        return { before, after: await page.evaluate(line), cut };
      },
      '.lanstage-widget__folded{font-family:"t-late",sans-serif}',
    );
    expect(d.before, "the fallback face holds more names").not.toBe(d.after);
    expect(d.cut, `"${d.after}" whole in the wide face`).toBe(false);
  });

  // The lead's plan-vs-build check (frame r2-10d): in Synthwave the rail fitted two banners and
  // the line; the frame fits three, its banners' padding trimmed, never their letters.
  it("8 games in the Pulse rail in Synthwave: three banners and the folded line", async () => {
    const d = await drawn("Pulse rail", 8, await synthwaveCss());
    expect(d.over).toBe(false);
    expect(d.rows.length).toBe(3);
    expect(d.more?.name).toBe("+5 more games");
  });

  // #1349: with 90 games the folded line was measured again for each game folded, every length
  // of its names each time, thousands of layouts: the player stood still for some 20 s, and the
  // layout guard's wait on the Pulse ran out. The line is measured once the fold has ended.
  it("90 games in the Pulse rail: the folded line is measured once, not once a game", async () => {
    const entry = poolEntry("now_playing", 8) as { view: { games: Record<string, unknown>[] } };
    const [first] = entry.view.games;
    entry.view.games = Array.from({ length: 90 }, (_, i) => ({ ...first, game_id: `g_${String(i)}`, name: `Demo Game ${String(i + 1)}`, players: 90 - i })); // prettier-ignore
    const d = await inBox("Pulse rail", { entry }, async (page) => {
      // A new size folds the box again (rows-fit.ts), now with the line's reads counted.
      await page.evaluate(() => {
        const w = window as unknown as { lanstageReads: number };
        w.lanstageReads = 0;
        // Over Element's own getter, which it reads on with the element as `this`.
        Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
          configurable: true,
          get(this: HTMLElement): number {
            if (this.classList.contains("lanstage-widget__folded")) w.lanstageReads += 1;
            return Reflect.get<Element, "scrollWidth">(Element.prototype, "scrollWidth", this);
          },
        });
      });
      await page.setViewportSize({ width: 2560, height: 1440 });
      await tick(page, 0);
      return page.evaluate(() => {
        const more = document.querySelector(".lanstage-widget--now_playing .lanstage-widget__row--others"); // prettier-ignore
        return {
          reads: (window as unknown as { lanstageReads: number }).lanstageReads,
          name: more?.querySelector(".lanstage-widget__name")?.textContent ?? "",
          folded: more?.querySelector(".lanstage-widget__folded:not([hidden])")?.textContent ?? "",
        };
      });
    });
    expect(d.name).toMatch(/^\+8\d more games$/);
    // "+87 more games" and its players leave the rail's line no room for a whole name.
    expect(d.folded).toBe("");
    expect(d.reads, "reads of the folded line's width").toBeGreaterThan(0);
    expect(d.reads, "reads of the folded line's width").toBeLessThan(20);
  });

  // #1413: the case above names no game, so the search up through the names that fit was never
  // counted. Short names in the wide hero: several fit, each line read once (all names first,
  // then one name more each time until one does not fit), never once a name per fold.
  it("90 short-named games in the Pulse hero: the names that fit are searched once", async () => {
    const entry = poolEntry("now_playing", 8) as { view: { games: Record<string, unknown>[] } };
    const [first] = entry.view.games;
    entry.view.games = Array.from({ length: 90 }, (_, i) => ({ ...first, game_id: `g_${String(i)}`, name: `G${String(i + 1)}`, players: 90 - i })); // prettier-ignore
    const d = await inBox("Pulse hero", { entry }, async (page) => {
      await page.evaluate(() => {
        const w = window as unknown as { lanstageReads: number };
        w.lanstageReads = 0;
        Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
          configurable: true,
          get(this: HTMLElement): number {
            if (this.classList.contains("lanstage-widget__folded")) w.lanstageReads += 1;
            return Reflect.get<Element, "scrollWidth">(Element.prototype, "scrollWidth", this);
          },
        });
      });
      await page.setViewportSize({ width: 2560, height: 1440 });
      await tick(page, 0);
      return page.evaluate(() => {
        const more = document.querySelector(".lanstage-widget--now_playing .lanstage-widget__row--others"); // prettier-ignore
        return {
          reads: (window as unknown as { lanstageReads: number }).lanstageReads,
          folded: more?.querySelector(".lanstage-widget__folded:not([hidden])")?.textContent ?? "",
        };
      });
    });
    expect(d.folded).toMatch(/ …$/);
    const named = d.folded.replace(/ …$/, "").split(", ");
    expect(named.length, "the names the line holds").toBeGreaterThanOrEqual(3);
    // One fit: all names, then 1, 2, … names and the first that does not fit.
    expect(d.reads, "reads of the folded line's width").toBeLessThanOrEqual(named.length + 2);
  });

  // The lead's plan-vs-build check: the letters in the display face read as outlined in
  // Synthwave; frame r3-10a draws them solid, in the body face, bold.
  it("draws the avatars' letters in the body face, bold", async () => {
    const entry = poolEntry("now_playing", 5) as { view: { games: Record<string, unknown>[] } };
    entry.view.games = entry.view.games.map((g) => ({ ...g, names: ["Juno", "Pike"] }));
    const look = await inBox(
      "Pulse hero",
      { entry },
      (page) =>
        page.evaluate(() => {
          const avatar = document.querySelector(".lanstage-widget__avatar");
          const body = getComputedStyle(document.documentElement).getPropertyValue("--lanstage-font-body"); // prettier-ignore
          const probe = document.createElement("span");
          probe.style.fontFamily = body;
          document.body.append(probe);
          const s = avatar === null ? null : getComputedStyle(avatar);
          return { family: s?.fontFamily, body: getComputedStyle(probe).fontFamily, weight: Number(s?.fontWeight) }; // prettier-ignore
        }),
      await synthwaveCss(),
    );
    expect(look.family).toBe(look.body);
    expect(look.weight).toBeGreaterThanOrEqual(700);
  });

  // The server lists twelve games and counts the rest in `others` (contracts/screen.md): the
  // folded row's "+N more games" counts the games it never listed too (the review of #1091).
  it('counts the games the server never listed in its "+N more games"', async () => {
    const entry = poolEntry("now_playing", 12) as { view: Record<string, unknown> };
    entry.view.others = { players: 30, game_count: 8 };
    const d = await inBox("Dashboard box", { entry }, (page) =>
      page.evaluate(() => {
        const el = document.querySelector<HTMLElement>(".lanstage-widget--now_playing");
        const rows = [...(el?.querySelectorAll(".lanstage-widget__row:not(.lanstage-widget__row--others)") ?? [])]; // prettier-ignore
        const hidden = rows.filter((r) => r.getClientRects().length === 0);
        const more = el?.querySelector(".lanstage-widget__row--others");
        const text = (r: Element | null | undefined, part: string) =>
          r?.querySelector(`.lanstage-widget__${part}`)?.textContent ?? "";
        return {
          hidden: hidden.length,
          players: hidden.reduce((sum, r) => sum + (parseFloat(text(r, "meta")) || 0), 0),
          name: text(more, "name"),
          meta: text(more, "meta"),
        };
      }),
    );
    expect(d.hidden).toBeGreaterThan(0);
    expect(d.name).toBe(`+${String(d.hidden + 8)} more games`);
    expect(d.meta).toBe(`${String(d.players + 30)} playing`);
  });
});

describe.skipIf(browser === undefined)("a long game name on a banner", { timeout: 120_000 }, () => {
  const LONG = "Demo Quest: The Long Winter Campaign";
  const GEOMETRY =
    ":root{--lanstage-radius:14px;--lanstage-border-width:2px;--lanstage-gap:1rem;--lanstage-safe-inset:48px}";
  const guard: () => LayoutProblem[] = layoutProblems;

  it.each(["Dashboard box", "Pulse rail", "Pulse hero"] as const)(
    "in the %s: whole, smaller or on two lines, never cut (the guard's long-names view)",
    async (box) => {
      const entry = poolEntry("now_playing", 5) as { view: { games: { name: string }[] } };
      entry.view.games = entry.view.games.map((g, i) => (i === 0 ? { ...g, name: LONG } : g));
      const problems = await inBox(box, { entry }, (page) => page.evaluate(guard), GEOMETRY);
      // The kit places every box "outside" its place (player-fit-sweep.browser.test.ts).
      expect(problems.filter((p) => p.check !== "outside").map((p) => `${p.check}: ${p.element}: ${p.detail}`)).toEqual([]); // prettier-ignore
    },
  );
});

describe.skipIf(browser === undefined)("Playing now's heading aside", { timeout: 120_000 }, () => {
  // Frames r3-10a and r2-10c: the hero counts its games and players, a box how many play.
  it.each([
    ["Pulse hero", /^5 games · \d+ players$/],
    ["Dashboard box", /^\d+ playing$/],
  ] as const)("%s says %s", async (box, said) => {
    const aside = await inBox(
      box,
      { entry: poolEntry("now_playing", 5) },
      (page) =>
      page.evaluate(() => document.querySelector<HTMLElement>(".lanstage-widget--now_playing .lanstage-widget__subtitle")?.innerText.trim() ?? null), // prettier-ignore
    );
    expect(aside).toMatch(said);
  });
});

// The lead's brief (#1088): one game grows as the grow step grows the frames' two (10b), a taller
// banner with bigger art and the two fact lines, centred in the box; never stretched to the box's
// height with its content at the top, nor the old stat card with its name over its count. With
// its art, as two games are banners only with art (games-banner.css); one without stays a card.
describe.skipIf(browser === undefined)("a lone game", { timeout: 120_000 }, () => {
  it.each(["Pulse hero", "Dashboard box"] as const)("in the %s is a grown banner, centred", async (box) => {
    const entry = poolEntry("now_playing", 1) as { view: { games: Record<string, unknown>[] } };
    const art = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 9'%3E%3Crect width='16' height='9' fill='%23639'/%3E%3C/svg%3E"; // prettier-ignore
    entry.view.games = entry.view.games.map((g) => ({ ...g, art_url: art, facts: [{ text: "since 21:40 · peak 6 at 22:15" }, { text: "9 h tonight" }] })); // prettier-ignore
    const d = await inBox(box, { entry }, (page) =>
      page.evaluate(() => {
        const el = document.querySelector<HTMLElement>(".lanstage-widget--now_playing");
        const body = el?.querySelector<HTMLElement>(".lanstage-widget__body");
        const row = body?.querySelector<HTMLElement>(".lanstage-widget__row");
        if (!el || !body || !row) throw new Error("no lone row");
        const b = body.getBoundingClientRect();
        const r = row.getBoundingClientRect();
        const name = row.querySelector(".lanstage-widget__name")?.getBoundingClientRect();
        const meta = row.querySelector(".lanstage-widget__meta")?.getBoundingClientRect();
        const floor = parseFloat(getComputedStyle(el).getPropertyValue("--lanstage-banner-floor"));
        const u = parseFloat(getComputedStyle(el).getPropertyValue("--lanstage-u")) || 0;
        return {
          floor: Number.isFinite(floor) ? floor : 9.35 * u,
          body: b.height,
          row: r.height,
          above: r.top - b.top,
          below: b.bottom - r.bottom,
          facts: [...row.querySelectorAll<HTMLElement>(".lanstage-widget__fact")].filter((f) => f.getClientRects().length > 0).length, // prettier-ignore
          // The banner's shape: the count beside the name, not under it.
          beside: name !== undefined && meta !== undefined && meta.left >= name.right - 1,
          // The name, the facts and the people sit in the middle of the banner, not at its top.
          contentMid: name !== undefined ? Math.abs((name.top - r.top) - (r.bottom - (row.querySelector(".lanstage-widget__who, .lanstage-widget__fact:last-of-type")?.getBoundingClientRect().bottom ?? name.bottom))) : 0, // prettier-ignore
        };
      }),
    );
    expect(d.facts, "the two fact lines").toBe(2);
    expect(d.beside, "the count beside the name").toBe(true);
    expect(d.row, "grown over the floor").toBeGreaterThan(1.3 * d.floor);
    expect(d.row, "not stretched to the box").toBeLessThan(0.8 * d.body);
    expect(Math.abs(d.above - d.below), "centred in the box").toBeLessThan(4);
    expect(d.contentMid, "its content centred in the banner").toBeLessThan(12);
  }); // prettier-ignore
});
