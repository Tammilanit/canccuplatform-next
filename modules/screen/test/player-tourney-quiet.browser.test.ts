/// <reference lib="dom" />
/**
 * Tournament updates are quiet (#1183, clips 18–20 and 23; the product owner: "no update effect,
 * simply a subtle change"), in Chromium: a sign-up, a lobby join or a voice join changes only that
 * item, and the phase's entrance and ring burst play once, when the phase starts. On the first
 * entrance the team cards deal in one by one and the voice discs come with their card; on the race
 * page the bars grow from the left, a rank change slides the rows, and the LIVE dot pulses. The
 * phases are the CI shots' own (pvb-tourney.mjs) on the Pulse, at party, the loudest level.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { bundle, draw, launch, screenPage, synthwaveCss, tick } from "./player-browser.js";
import { PVB_TOURNEY } from "./stack/pvb-tourney.mjs";

interface State {
  state_version: number;
  time: string;
  display: Record<string, unknown>;
  regions: { claim?: { template?: string; content: Record<string, unknown> } | null }[];
}
type Own = Record<string, unknown>;
const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: State;
  }
).landscape;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const STAGE = ".lanstage-region--_full > .lanstage-widget--tournament";

/** The view's phase drawn at `level`, its first entrance played out. */
async function open(view: string, level = "party"): Promise<{ page: Page; state: State }> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const hand = PVB_TOURNEY[view]?.[1] as (s: State) => State;
  const state = hand({ ...structuredClone(PULSE), time: new Date().toISOString() });
  state.display = { ...state.display, motion_level: level };
  const page = await screenPage(browser, code, [1920, 1080], Date.parse(state.time), await synthwaveCss()); // prettier-ignore
  await draw(page, state);
  return { page, state };
}

/** Every finite animation over: the screen as it stands once the entrance has played. */
const settle = (page: Page) =>
  page.evaluate(() => {
    for (const a of document.getAnimations())
      if (a.effect?.getTiming().iterations !== Infinity) a.finish();
  });

/** The same state, one version on, its phase's own fields changed by `edit` (reel.mjs's hand). */
async function update(page: Page, state: State, edit: (own: Own) => Own): Promise<State> {
  const next = structuredClone(state);
  next.state_version += 1;
  for (const r of next.regions) {
    const c = r.claim;
    if (c?.template !== "tournament") continue;
    const kind = c.content.kind as string;
    c.content[kind] = edit(c.content[kind] as Own);
  }
  await draw(page, next);
  await tick(page, 0);
  return next;
}

interface Running {
  name: string;
  target: string;
  delay: number;
}
/** The finite animations running or about to in the stage, with what they move. */
const running = (page: Page) =>
  page.evaluate((stage): Running[] => {
    const box = document.querySelector(stage);
    if (box === null) throw new Error("no stage");
    return document
      .getAnimations()
      .filter((a) => {
        const t = a.effect as KeyframeEffect | null;
        const el = t?.target;
        return (
          t?.getTiming().iterations !== Infinity &&
          a.playState !== "finished" &&
          el instanceof Element &&
          (el === box || box.contains(el))
        );
      })
      .map((a) => {
        const t = a.effect as KeyframeEffect;
        const el = t.target as Element;
        const name = a instanceof CSSAnimation ? a.animationName : "script";
        return { name, target: `${el.className}${t.pseudoElement ?? ""}`, delay: Number(t.getTiming().delay) }; // prettier-ignore
      });
  }, STAGE);

const ENTRANCES = [
  "lanstage-tourney-in",
  "lanstage-pop",
  "lanstage-burst",
  "lanstage-sweep",
  "lanstage-tilt",
];

describe.skipIf(browser === undefined)("quiet tournament updates", () => {
  it("a sign-up in the last call pops only the new slot and plays no entrance again", async () => {
    const { page, state } = await open("pvb-tourney-r2-02-last-call");
    try {
      await settle(page);
      const bursts = await page.locator(`${STAGE} .lanstage-fx-layer--burst`).count();
      await update(page, state, (o) => ({ ...o, registered_count: 10, bar: 12, slots: (o.slots as unknown[]).map((_, i) => ({ state: i < 10 ? "filled" : "open" })), left_text: "6 places left of 16" })); // prettier-ignore
      const now = await running(page);
      expect(
        now.filter((a) => ENTRANCES.includes(a.name)),
        JSON.stringify(now),
      ).toEqual([]);
      // The spent burst of the entrance may go with the redraw; no new one plays.
      expect(await page.locator(`${STAGE} .lanstage-fx-layer--burst`).count()).toBeLessThanOrEqual(
        bursts,
      );
      // The tenth slot changes, and only it among the slots.
      const slots = now.filter((a) => a.target.includes("tw-slot"));
      expect(slots.length, JSON.stringify(now)).toBe(1);
      const tenth = await page.$eval(`${STAGE} .lanstage-widget__tw-slots > :nth-child(10)`, (el) => el.getAnimations().length); // prettier-ignore
      expect(tenth).toBe(1);
      // The count rolls to its new value.
      expect(
        now.some((a) => a.name === "lanstage-roll"),
        JSON.stringify(now),
      ).toBe(true);
    } finally {
      await page.close();
    }
  });

  it("a lobby join takes the name off the list and plays no entrance again", async () => {
    const { page, state } = await open("pvb-tourney-r2-03a-lobby-12");
    try {
      await settle(page);
      const first = await page.$eval(`${STAGE} .lanstage-widget__tourney-names > li`, (el) => el.textContent); // prettier-ignore
      await update(page, state, (o) => {
        const here = o.here as { count: number; of: number };
        return { ...o, here: { ...here, count: here.count + 1 }, waiting: { count: (o.missing as unknown[]).length - 1 }, missing: (o.missing as unknown[]).slice(1) }; // prettier-ignore
      });
      const now = await running(page);
      expect(
        now.filter((a) => ENTRANCES.includes(a.name)),
        JSON.stringify(now),
      ).toEqual([]);
      const names = await page.$$eval(`${STAGE} .lanstage-widget__tourney-names > li`, (els) => els.map((el) => el.textContent)); // prettier-ignore
      expect(names).not.toContain(first);
    } finally {
      await page.close();
    }
  });

  it("deals the team cards in one by one, each with its voice discs", async () => {
    const { page } = await open("pvb-tourney-r2-04-teams-revealed");
    try {
      const now = await running(page);
      const cards = now.filter((a) => /(^| )lanstage-widget__tw-team( |$)/.test(a.target));
      expect(cards.length, JSON.stringify(now)).toBeGreaterThan(3);
      expect(new Set(cards.map((a) => a.delay)).size).toBe(cards.length);
      const discs = now.filter((a) => a.target.includes("tw-voice--in"));
      expect(discs.length).toBeGreaterThan(3);
      expect(new Set(discs.map((a) => a.delay)).size).toBeGreaterThan(1);
    } finally {
      await page.close();
    }
  });

  it("a voice join changes only that player's disc", async () => {
    const { page, state } = await open("pvb-tourney-r2-04-teams-revealed");
    try {
      await settle(page);
      await update(page, state, (o) => ({ ...o, teams: (o.teams as { members: Own[] }[]).map((t) => ({ ...t, members: t.members.map((m) => (m.name === "Pike" ? { ...m, voice: "in" } : m)) })) })); // prettier-ignore
      const now = await running(page);
      expect(
        now.filter((a) => ENTRANCES.includes(a.name)),
        JSON.stringify(now),
      ).toEqual([]);
      expect(
        now.map((a) => a.target),
        JSON.stringify(now),
      ).toEqual([expect.stringContaining("tw-voice--in")]);
      const pike = await page.$eval(`${STAGE} .lanstage-widget__tw-voice--in`, () => true);
      expect(pike).toBe(true);
    } finally {
      await page.close();
    }
  });

  it("pops a disc again when the same player changes in the next update too", async () => {
    const { page, state } = await open("pvb-tourney-r2-04-teams-revealed");
    const pike = (voice: string) => (o: Own) => ({ ...o, teams: (o.teams as { members: Own[] }[]).map((t) => ({ ...t, members: t.members.map((m) => (m.name === "Pike" ? { ...m, voice } : m)) })) }); // prettier-ignore
    try {
      await settle(page);
      const joined = await update(page, state, pike("in"));
      await settle(page);
      await update(page, joined, pike("out"));
      const now = await running(page);
      expect(
        now.filter((a) => a.target.includes("tw-voice")),
        JSON.stringify(now),
      ).toHaveLength(1);
    } finally {
      await page.close();
    }
  });

  it("grows the race's bars from the left, and slides the rows on a rank change", async () => {
    const { page, state } = await open("pvb-tourney-r4-06c-race-tip");
    try {
      const grow = await page.$$eval(`${STAGE} .lanstage-is-on .lanstage-widget__tw-bar`, (bars) =>
        bars.map((b) => b.getAnimations().length),
      );
      expect(grow.length).toBeGreaterThan(3);
      expect(grow.every((n) => n === 1)).toBe(true);
      await settle(page);
      const rowOf = (name: string) =>
        page.$eval(
          STAGE,
          (box, name) => {
            const row = [...box.querySelectorAll(".lanstage-is-on .lanstage-widget__tw-race-row")].find((r) => r.querySelector(".lanstage-widget__tw-bar-name")?.textContent === name); // prettier-ignore
            if (row === undefined) throw new Error(`no row ${name}`);
            for (const a of row.getAnimations()) {
              a.pause();
              a.currentTime = 0;
            }
            return { y: Math.round(row.getBoundingClientRect().top), moving: row.getAnimations().length }; // prettier-ignore
          },
          name,
        );
      const [juno, pike] = [await rowOf("Juno"), await rowOf("Pike")];
      await update(page, state, (o) => {
        const cycle = o.cycle as { race: Own }[];
        const race = cycle[0]?.race as { in_rows: Own[]; out_rows: Own[] };
        const j = { ...race.out_rows[0], rank: 4, points: 13, zone: "in", in_final: true, bar: 16 };
        const p = { ...race.in_rows[3], rank: 5, zone: "out", in_final: false };
        return { ...o, cycle: [{ ...cycle[0], race: { ...race, in_rows: [...race.in_rows.slice(0, 3), j], out_rows: [p, ...race.out_rows.slice(1)] } }] }; // prettier-ignore
      });
      const now = await running(page);
      expect(
        now.filter((a) => ENTRANCES.includes(a.name)),
        JSON.stringify(now),
      ).toEqual([]);
      // Each starts where the other's row was, and slides to its own.
      const [j2, p2] = [await rowOf("Juno"), await rowOf("Pike")];
      expect(j2.moving).toBe(1);
      expect(p2.moving).toBe(1);
      expect(Math.abs(j2.y - juno.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(p2.y - pike.y)).toBeLessThanOrEqual(1);
    } finally {
      await page.close();
    }
  });

  it("pulses the live page's LIVE dot", async () => {
    const { page } = await open("pvb-tourney-06a-live-now-playing");
    try {
      const pulses = await page.$eval(
        `${STAGE} .lanstage-is-on .lanstage-widget__tw-now-title > .lanstage-widget__tw-chip`,
        (chip) =>
          // prettier-ignore
          document.getAnimations().filter((a) => {
          const t = a.effect as KeyframeEffect | null;
          return t?.target === chip && t.pseudoElement === "::before" && t.getTiming().iterations === Infinity; // prettier-ignore
        }).length,
      );
      expect(pulses).toBe(1);
    } finally {
      await page.close();
    }
  });
});
