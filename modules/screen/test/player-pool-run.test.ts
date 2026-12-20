// @vitest-environment happy-dom
/**
 * The real player over a composed Dashboard for 30 simulated minutes (#977): the PO's live demo
 * showed the same widget in two or three boxes during fades, boxes swapping far too often
 * (`right_now` 109 and `top_games` 91 changes in 30 min against 35–55 s turns) and two boxes
 * drawing nothing while their widgets had data. Each second the run checks what is on the page:
 * no box blank while a live widget is unshown, no widget in two boxes at once, fades included;
 * and at the end, that each box turned at its own pace.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Screen } from "../player/src/screen.js";
import type { ScreenState } from "../player/src/state.js";
import { buildRegions } from "../src/compose/build.js";
import { ALL_LIVE, POOL_NOW, liveFacts } from "./pool-facts.js";
import type { LiveType } from "./pool-facts.js";

const RUN_S = 30 * 60;
const OWN = new Set(["header", "ticker", "_full", "_overlay"]);

function stateOf(live: readonly LiveType[], layoutId: string): ScreenState {
  const { layout, regions } = buildRegions({
    zone: { key: "main", layoutId, regions: {} },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts: liveFacts(live),
  });
  return {
    state_version: 3,
    time: POOL_NOW.toISOString(),
    tenant: { id: "demo", name: "Demo Event", time_zone: "UTC", status: "live" },
    device: { id: "dv_1", name: "Hall left", mirror: false },
    zone: { key: "main", name: "Main hall", epoch: "e1" },
    bundle: { version: "1.0.0" },
    theme: { revision: 1, tokens_css_url: null, css_url: null, logo_url: null, templates: [] },
    layout,
    regions,
    ticker: null,
    display: { motion: "calm", drift: false },
  } as unknown as ScreenState;
}

const typeOf = (el: Element): string =>
  [...el.classList].find((c) => c.startsWith("lanstage-widget--"))?.slice(17) ?? "";

/**
 * What a box draws, as its turn: the run of show's Hours page is the coming hours' line in the run
 * of show's own box and turn (#1088), so a box not dealt the line draws it as `agenda_now`.
 */
const turnOf = (r: ScreenState["regions"][number], el: Element): string => {
  const type = typeOf(el);
  const dealt = r.order.some((i) => r.widgets[i]?.widget === type);
  return type === "agenda_timeline" && !dealt ? "agenda_now" : type;
};

interface Run {
  /** Per second, the problems seen then. */
  problems: string[];
  /** Per box, the widget types it turned to, in order, and when. */
  turns: Map<string, { type: string; at: number }[]>;
}

async function run(state: ScreenState): Promise<Run> {
  vi.useFakeTimers({ now: POOL_NOW.getTime() });
  const screen = new Screen({ serverNow: () => Date.now(), reducedMotion: () => false });
  const root = screen.draw(state);
  const pooled = state.regions.filter((r) => !OWN.has(r.role ?? "") && !OWN.has(r.id));
  const live = new Set(
    pooled.flatMap((r) => r.order.map((i) => r.widgets[i]?.widget ?? "")).filter(Boolean),
  );
  const problems: string[] = [];
  const turns = new Map<string, { type: string; at: number }[]>();
  for (let s = 0; s < RUN_S; s++) {
    // Async: the fade waits on a promise (slots.ts), which must settle as on a screen.
    await vi.advanceTimersByTimeAsync(1000);
    screen.tick();
    const where = new Map<string, string[]>();
    const blank: string[] = [];
    for (const r of pooled) {
      const box = root.querySelector(`.lanstage-region--${r.id}`);
      if (box === null || (box as HTMLElement).hidden) continue;
      // On the page: every widget not still waiting, unseen, to fade in; one fading out counts.
      const drawn = [...box.children].filter(
        (c) =>
          c.classList.contains("lanstage-widget") && !c.classList.contains("lanstage-slot--in"),
      );
      for (const d of drawn) where.set(turnOf(r, d), [...(where.get(turnOf(r, d)) ?? []), r.id]);
      const shows = drawn.map((d) => turnOf(r, d)).filter((t) => live.has(t));
      if (shows.length === 0) blank.push(r.id);
      const own = box.querySelector(":scope > .lanstage-widget.lanstage-is-active");
      const now = own === null ? "" : turnOf(r, own);
      const list = turns.get(r.id) ?? [];
      if (now !== "" && list.at(-1)?.type !== now) list.push({ type: now, at: s });
      turns.set(r.id, list);
    }
    for (const [type, drawnIn] of where) {
      // One box fading from one graph to the next draws the type twice in itself (#987): fine.
      const boxes = [...new Set(drawnIn)];
      if (boxes.length > 1 && live.has(type)) problems.push(`${String(s)}s ${type} in ${boxes.join(", ")}`); // prettier-ignore
    }
    const unshown = [...live].filter((t) => !where.has(t));
    if (blank.length > 0 && unshown.length > 0)
      problems.push(`${String(s)}s blank ${blank.join(", ")} while ${unshown.join(", ")} wait`);
  }
  screen.stop();
  return { problems, turns };
}

describe("the Dashboard's pool boxes over 30 minutes (#977)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([3, 4, 8])(
    "with %i live widgets: never blank, never one widget twice",
    async (n) => {
      const { problems } = await run(stateOf(ALL_LIVE.slice(0, n), "dashboard"));
      expect(problems.slice(0, 6).join(" | ")).toBe("");
    },
    120_000,
  );

  it("turns each box at its own pace, a whole turn each", async () => {
    const state = stateOf(ALL_LIVE, "dashboard");
    const { turns } = await run(state);
    for (const r of state.regions) {
      const list = turns.get(r.id);
      if (list === undefined || r.order.length < 2) continue;
      const dwell = r.widgets[r.order[0] ?? 0]?.dwell_seconds ?? 0;
      // At most one change a turn, the choreographer's few seconds aside.
      expect(list.length - 1, r.id).toBeLessThanOrEqual(Math.ceil(RUN_S / dwell) + 1);
      const lengths = list.slice(1, -1).map((t, i) => (list[i + 2]?.at ?? 0) - t.at);
      for (const l of lengths) expect(l, r.id).toBeGreaterThanOrEqual(dwell - 10);
    }
  }, 120_000);
});

describe("a box's turn is whole (#977)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps its widget when a larger box turns to the same, which goes on instead", async () => {
    // A shared list, as a theme may still give two boxes: the larger turns to Right now 20 s
    // into the smaller's minute on it. Before, the smaller one gave it up mid-turn.
    const state = stateOf(ALL_LIVE, "dashboard");
    const views = new Map(state.regions.flatMap((r) => r.widgets.map((w) => [w.widget, w])));
    const box = (id: string, columns: number, types: string[], dwell: number) => ({
      ...(state.regions.find((r) => r.id === "online") as ScreenState["regions"][number]),
      id,
      role: null,
      rotation: "sequence",
      area: { column: id === "big" ? 1 : 9, row: 2, columns, rows: 5 },
      widgets: types.map((t) => ({ ...views.get(t), dwell_seconds: dwell })),
      order: types.map((_, i) => i),
    });
    const regions = [
      box("big", 8, ["top_games", "stats"], 20),
      box("small", 4, ["stats", "voice_rooms"], 60),
    ];
    vi.useFakeTimers({ now: POOL_NOW.getTime() });
    const screen = new Screen({ serverNow: () => Date.now(), reducedMotion: () => false });
    const root = screen.draw({ ...state, regions } as unknown as ScreenState);
    const active = (id: string) =>
      typeOf(
        root.querySelector(
          `.lanstage-region--${id} > .lanstage-widget.lanstage-is-active`,
        ) as Element,
      );
    const seen: string[] = [];
    for (let s = 1; s <= 55; s++) {
      await vi.advanceTimersByTimeAsync(1000);
      screen.tick();
      seen.push(`${active("big")}/${active("small")}`);
    }
    expect(new Set(seen.slice(2).map((p) => p.split("/")[1]))).toEqual(new Set(["stats"]));
    expect(seen.filter((p) => p === "stats/stats")).toEqual([]);
  });
});

describe("a swap goes out, then in (#977)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("brings the incoming content only once the outgoing content has left", async () => {
    const state = stateOf(ALL_LIVE, "dashboard");
    const views = new Map(state.regions.flatMap((r) => r.widgets.map((w) => [w.widget, w])));
    const rail = {
      ...(state.regions.find((r) => r.id === "rail") as ScreenState["regions"][number]),
      rotation: "sequence",
      widgets: ["countdown", "agenda_timeline"].map((t) => ({
        ...views.get(t),
        dwell_seconds: 10,
      })),
      order: [0, 1],
    };
    vi.useFakeTimers({ now: POOL_NOW.getTime() + 8000 });
    const screen = new Screen({ serverNow: () => Date.now(), reducedMotion: () => false });
    const root = screen.draw({ ...state, regions: [rail] } as unknown as ScreenState);
    const box = root.querySelector(".lanstage-region--rail") as HTMLElement;
    const outSince = new Map<Element, number>();
    const showSince = new Map<Element, number>();
    for (let ms = 0; ms < 8000; ms += 100) {
      await vi.advanceTimersByTimeAsync(100);
      if (ms % 1000 === 0) screen.tick();
      for (const w of box.querySelectorAll(":scope > .lanstage-widget")) {
        const c = w.classList;
        if (c.contains("lanstage-slot--out") && !outSince.has(w)) outSince.set(w, ms);
        const hidden = ["--in", "--hold", "--out"].some((s) => c.contains(`lanstage-slot${s}`));
        if (!hidden && !showSince.has(w)) showSince.set(w, ms);
      }
    }
    expect(outSince.size).toBeGreaterThan(0);
    // The fade at `calm` is 1.2 s: each content waits the 600 ms its predecessor takes to leave.
    for (const out of outSince.values()) {
      const next = [...showSince.values()].filter((s) => s >= out).sort((a, b) => a - b)[0];
      expect(next === undefined || next - out >= 500, `${String(out)} → ${String(next)}`).toBe(
        true,
      );
    }
  });
});

describe("the out-then-in rule (#977)", () => {
  it("leaves a card's art at the card's opacity", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync("player/src/screen.css", "utf8");
    const rules = css.match(/\.lanstage-slot--(?:out|hold|show) > [^,{]*/g) ?? [];
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) expect(r).toContain(":not(.lanstage-widget__art)");
  });
});

describe("an idle ticker (#977)", () => {
  it("hides rather than repeat the event's name, and shows its lines when it has some", () => {
    const state = stateOf(ALL_LIVE, "dashboard");
    const ticker = state.regions.find((r) => r.role === "ticker");
    if (ticker === undefined) throw new Error("no ticker");
    const root = new Screen({ serverNow: () => Date.now(), reducedMotion: () => false }).draw(
      state,
    );
    const box = root.querySelector(".lanstage-region--ticker") as HTMLElement;
    expect(box.hidden).toBe(true);
    expect(box.querySelector(".lanstage-widget--logo")).toBeNull();
    const w = ticker.widgets[0];
    if (w === undefined) throw new Error("no ticker widget");
    w.view = { ...w.view, text: "Keep the aisles clear", empty: false };
    ticker.order = [0];
    const shown = new Screen({ serverNow: () => Date.now(), reducedMotion: () => false }).draw(
      state,
    );
    expect((shown.querySelector(".lanstage-region--ticker") as HTMLElement).hidden).toBe(false);
  });
});

describe("a claim pre-empts the pool (#977)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // The pool's whole turns hold rotations only: a fired story (Moments' claim in the hero, the
  // rail its fallback) shows at once, mid-turn too, each step on the tick it starts.
  it.each([7, 23, 41])("draws a claim arriving %i s into a turn on the next frame", async (s) => {
    const state = stateOf(ALL_LIVE, "dashboard");
    vi.useFakeTimers({ now: POOL_NOW.getTime() });
    const screen = new Screen({ serverNow: () => Date.now(), reducedMotion: () => false });
    const root = screen.draw(state);
    for (let i = 0; i < s; i++) {
      await vi.advanceTimersByTimeAsync(1000);
      screen.tick();
    }
    const hero = state.regions.find((r) => r.role === "hero");
    if (hero === undefined) throw new Error("no hero");
    const claim = {
      override_id: "ov_story",
      hidden: false,
      role: "hero",
      rank: 50,
      template: "title_card",
      content: { title: "Check in for the next session", subtitle: "", image_url: null },
      steps: [
        { template: "sting", content: { text: "Doors are open", image_url: null }, duration_ms: 3000 }, // prettier-ignore
        { template: "title_card", content: { title: "Check in for the next session", subtitle: "On the hub", image_url: null }, duration_ms: 20_000 }, // prettier-ignore
      ],
      sound: null,
      on_end: "resume",
      starts_at: new Date(Date.now()).toISOString(),
      ends_at: null,
      expires_at: null,
    };
    const claimed = {
      ...state,
      regions: state.regions.map((r) => (r.id === hero.id ? { ...r, claim } : r)),
    } as ScreenState;
    const box = root.querySelector(`.lanstage-region--${hero.id}`) as HTMLElement;
    const active = () => box.querySelector(":scope > .lanstage-widget.lanstage-is-active");
    screen.draw(claimed);
    await vi.advanceTimersByTimeAsync(0);
    expect(active()?.classList.contains("lanstage-is-claim")).toBe(true);
    expect(active()?.textContent).toContain("Doors are open");
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(1000);
      screen.tick();
    }
    expect(active()?.classList.contains("lanstage-is-claim")).toBe(true);
    expect(active()?.textContent).toContain("Check in for the next session");
    screen.stop();
  });
});
