/**
 * Draws a zone's composed state (plan #109, D2 and S5–S7, S11): the layout's grid letterboxed to
 * its aspect, each region in its cells, its claim or else the widget its rotation shows now or its
 * idle choice, and the screen's motion and burn-in drift. The DOM is kept between states, so a push changes only
 * what it changed and a fade in progress is never cut short by an unrelated update.
 */
import { animateAnnouncements } from "./announce-motion.js";
import { claimEnd, claimOf, claimShown } from "./claims.js";
import { applyCue } from "./cues.js";
import type { ClaimState } from "./claims.js";
import { driftAt, screenScale } from "./display.js";
import type { Motion } from "./display.js";
import { legacyMotion, motionStyleOf } from "@canccu/ui";
import { MotionLayer, levelOf } from "./motion.js";
import { SceneLayer } from "./scene.js";
import { LevelGate } from "./level-gate.js";
import { StageLayer, lifeOf } from "./stage.js";
import type { BackdropView } from "./stage.js";
import { idleOf } from "./idle.js";
import type { Shown } from "./idle.js";
import { Choreographer } from "./pacing.js";
import { lowerThirdAt, syncLowerThird } from "./lower-third.js";
import { syncMarks } from "./rotation-marks.js";
import { shownAt } from "./rotation.js";
import { fitTickers, speedOf } from "./ticker.js";
import { markWide } from "./fit.js";
import { ColumnMerge } from "./box-merge.js";
import { fitAll } from "./fit-engine.js";
import { syncHeaderChips } from "./header-chips.js";
import { fitHeaderLine } from "./header-line.js";
import { fitAboveMarks } from "./marks-room.js";
import { placedShown } from "./placement.js";
import { placeRegions } from "./overlay-room.js";
import { syncChip } from "./box-chip.js";
import type { Region, ScreenState } from "./state.js";
import { glideFrame } from "./glide.js";
import { enterSlot } from "./slots.js";
import { applySmoothness, fadeMs } from "./smoothness.js";
import { turnIndexOf, turnShown } from "./turns.js";
import type { Choice } from "./turns.js";
import { secondTick } from "./second-tick.js";
import { drawWidget, fillCountdowns, liveView } from "./widget.js";
import { countUps, dealFinalists, slideRows, turnFrames, turnPages } from "./tourney-motion.js";
import { layoutKey, outFirst, ratioOf, rotationKey } from "./screen-keys.js";

export interface ScreenHost {
  /** This device's clock corrected to the server's. */
  serverNow(): number;
  reducedMotion(): boolean;
  /** The page marked itself offline (`canccu-is-offline`): server-kept widgets dim. */
  offline?(): boolean;
}

interface Drawn {
  el: HTMLElement;
  shown: Shown | null;
  json: string;
  slot: HTMLElement | null;
  state: Region;
  /** The claim the region showed last, to see it end. */
  claim: ClaimState | null;
  /** After a claim with `on_end: next`: the widget shown instead of the rotation's, until when. */
  next: { index: number | null; until: number } | null;
  /** The hero's rotation marks while it rotates (mockup 02): a bar and a dot per widget. */
  marks: HTMLElement | null;
  /** When the clock's turn ends that the box chose what it shows for (placement.ts). */
  turnEnd: number;
}

const grid = (n: number): string => `repeat(${String(n)}, minmax(0, 1fr))`;

/** An overlay claim on the screen now: one waiting under a takeover it ranks below is not. */
function barShown(state: ScreenState, now: number, takeover: boolean): boolean {
  const bar = claimOf(state.regions.find((r) => r.role === "overlay")?.claim);
  return bar !== null && (!bar.hidden || !takeover) && claimShown(bar, now) !== null;
}

export class Screen {
  root: HTMLElement = document.createElement("main");
  private layoutKey = "";
  private regions = new Map<string, Drawn>();
  private state: ScreenState | null = null;
  /** Stops the screen's clock. */
  private timer: (() => void) | undefined;
  private frame: number | undefined;
  /** The level, pack and effects live on `<body>` (contracts/theming.md, Classes). */
  private readonly motion = new MotionLayer(document.body);
  private readonly stage = new StageLayer(document.body);
  private readonly scene = new SceneLayer(document.body);
  private readonly pace = new Choreographer();
  /** A new level waits for the hero's next turn (#787 D13); the turn the hero showed last tick. */
  private readonly gate = new LevelGate();
  private readonly merge = new ColumnMerge();
  private heroTurn: string | null = null;

  constructor(private readonly host: ScreenHost) {}

  /** Draw a state; the same layout keeps its elements, another starts over. */
  draw(state: ScreenState): HTMLElement {
    this.state = state;
    const layout = state.layout ?? { id: "pulse", aspect: "16:9", grid: { columns: 12, rows: 12 } };
    if (layoutKey(layout) !== this.layoutKey) {
      this.layoutKey = layoutKey(layout);
      this.regions.clear();
      this.root = document.createElement("main");
      this.root.className = `canccu-layout canccu-layout--${layout.id}`;
      this.root.style.setProperty("--canccu-layout-ratio", String(ratioOf(layout.aspect)));
      this.root.toggleAttribute("data-portrait", ratioOf(layout.aspect) < 1);
      // canccu-grid: fixed screen — from the theme's layout (contracts/theme.schema.json)
      this.root.style.setProperty("grid-template-columns", grid(layout.grid.columns));
      this.root.style.setProperty("grid-template-rows", grid(layout.grid.rows));
    }
    const appearance = (state.ticker as { appearance?: unknown } | null)?.appearance;
    if (typeof appearance === "string") this.root.dataset.ticker = appearance;
    else delete this.root.dataset.ticker;
    const ids = new Set(state.regions.map((r) => r.id));
    for (const [id, drawn] of this.regions) {
      if (!ids.has(id)) {
        drawn.el.remove();
        this.regions.delete(id);
      }
    }
    for (const r of state.regions) this.place(r);
    this.tick();
    return this.root;
  }

  /** Run the screen's clock: every whole second of server time, so rotations change on time. */
  start(): void {
    if (this.timer !== undefined) return;
    this.timer = secondTick(
      () => this.host.serverNow(),
      () => {
        this.tick();
      },
    );
    // Between the ticks the bars glide on the same clock (glide.ts, #922).
    const frame = (): void => {
      glideFrame(this.root, this.host.serverNow());
      this.frame = requestAnimationFrame(frame);
    };
    if (typeof requestAnimationFrame === "function") this.frame = requestAnimationFrame(frame);
  }

  stop(): void {
    this.timer?.();
    this.timer = undefined;
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
  }

  private place(r: Region): void {
    let drawn = this.regions.get(r.id);
    if (drawn === undefined) {
      const el = document.createElement("section");
      el.className = `canccu-region canccu-region--${r.id}`;
      drawn = {
        el,
        shown: null,
        json: "",
        slot: null,
        state: r,
        claim: null,
        next: null,
        marks: null,
        turnEnd: Number.NaN,
      };
      this.regions.set(r.id, drawn);
      this.root.append(el);
    }
    // A skip worked out on the old rotation means nothing on a new one.
    if (rotationKey(r) !== rotationKey(drawn.state)) drawn.next = null;
    drawn.state = r;
    const { el } = drawn;
    if (r.role === null) delete el.dataset.role;
    else el.dataset.role = r.role;
    // Its cells: placeRegions, on the tick that follows.
    el.style.setProperty("z-index", String(r.layer));
  }

  /** Bring every region, the clock, the countdowns, motion and drift up to the server's now. */
  tick(): void {
    const state = this.state;
    if (state === null) return;
    const now = this.host.serverNow();
    const level = this.gate.level(
      levelOf(state.display, this.host.reducedMotion()),
      this.heroTurn,
      now,
    );
    const motion = legacyMotion(level);
    this.root.dataset.motion = motion;
    applySmoothness(this.root, state.display?.smoothness);
    // Read each tick, so a window resized (a kiosk's display changed) follows within a second.
    const layout = state.layout ?? { aspect: "16:9" };
    const scale = String(screenScale(innerWidth, innerHeight, ratioOf(layout.aspect)));
    if (this.root.style.getPropertyValue("--canccu-screen-scale") !== scale)
      this.root.style.setProperty("--canccu-screen-scale", scale);
    // A takeover hides every region but itself and the overlay (screen.css), until it ends here.
    const full = claimOf(state.regions.find((r) => r.role === "full")?.claim);
    const takeover = full !== null && !full.hidden && claimShown(full, now) !== null;
    // Space-separated, so a look matches each with `~=`: what stays drawn beside it (claims.css).
    if (takeover) this.root.dataset.takeover = keptBy(full);
    else delete this.root.dataset.takeover;
    const drawns = [...this.regions.values()];
    const rows = state.layout?.grid.rows ?? 12;
    const bar = barShown(state, now, takeover);
    placeRegions(this.root, drawns, rows, bar, this.merge.areas);
    const chosen = drawns.map((drawn) => this.choose(drawn, state, now, takeover));
    const zoneKey = state.zone?.key ?? "";
    const turnEnds = drawns.map((d) => shownAt(d.state, zoneKey, now).until);
    const shown = placedShown(drawns, chosen, turnEnds, state, now, (ids) =>
      this.pace.release(ids, now),
    );
    for (const [i, drawn] of drawns.entries()) {
      const next = shown[i] ?? null;
      if (typeof next !== "object" || next?.key !== drawn.shown?.key)
        drawn.turnEnd = turnEnds[i] ?? Number.NaN;
      this.show(drawn, next, motion);
      // A step's own cue picture wins over the claim's, from the step's start (#114).
      applyCue(drawn.el, (typeof next === "object" ? next?.cue : undefined) ?? drawn.claim, now);
      const zone = state.zone?.key ?? "";
      const turn = turnIndexOf(next);
      drawn.marks = syncMarks(drawn.marks, drawn.el, drawn.state, turn, zone, now);
      syncChip(drawn.el, drawn.state, state.theme.templates, now);
      if (drawn.state.role === "hero") {
        this.heroTurn = turn === null ? null : String(turn);
        syncLowerThird(drawn.el, takeover ? null : lowerThirdAt(drawn.state, state, now, turn));
      }
    }
    fillCountdowns(this.root, now);
    dealFinalists(this.root, now);
    turnPages(this.root, now);
    turnFrames(this.root, now);
    countUps(this.root, motion === "none");
    const life = lifeOf(state);
    const style = motionStyleOf(state.display?.motion_style);
    const hype = life.hype?.phase as string | undefined;
    this.motion.apply(this.root, level, style, now, hype, state.state_version);
    this.stage.apply(state.display?.stage, level, now, state.theme.backdrop as BackdropView, life);
    this.scene.apply(state.display?.scene);
    fitTickers(this.root, motion, now, speedOf(state.ticker));
    markWide(this.root);
    fitAll(this.root, now);
    this.merge.update(drawns, takeover || bar, () => {
      placeRegions(this.root, drawns, rows, bar, this.merge.areas);
      fitAll(this.root, now);
    });
    // After the fits: the rows' places at rest are where they slide from and to.
    slideRows(this.root);
    syncHeaderChips(this.root, now);
    fitHeaderLine(this.root);
    fitAboveMarks(this.root);
    animateAnnouncements(this.root, now, level);
    if (state.display?.drift === true) {
      const { x, y } = driftAt(now);
      this.root.style.setProperty("--canccu-drift-x", String(x));
      this.root.style.setProperty("--canccu-drift-y", String(y));
    } else {
      this.root.style.removeProperty("--canccu-drift-x");
      this.root.style.removeProperty("--canccu-drift-y");
    }
  }

  /**
   * The region's claim, else the rotation's widget now, else the region's idle choice; null draws
   * nothing. A `hidden` claim waits while the takeover above it runs, and shows once it ends.
   */
  private choose(drawn: Drawn, state: ScreenState, now: number, takeover: boolean): Choice {
    const r = drawn.state;
    const zone = state.zone?.key ?? "";
    const claim = claimOf(r.claim);
    const shown = claim === null ? null : claimShown(claim, now);
    if (claim !== null && shown !== null) {
      if (!claim.hidden || !takeover) {
        drawn.claim = claim;
        drawn.next = null;
        const view = liveView(shown.type, shown.view, now, state.tenant.time_zone);
        return { ...shown, view, template: null, dims: false };
      }
    } else if (drawn.claim !== null) {
      // The claim ended here, or a state dropped it: `next` skips the rest of the widget the
      // rotation would show at its end (contracts/screen.md, `on_end`).
      if (drawn.claim.on_end === "next") {
        const at = Math.min(claimEnd(drawn.claim) ?? now, now);
        // With nothing rotating there is nothing to skip; an endless `next` would hold the idle
        // choice even after widgets arrive.
        const { index: cur, until } = shownAt(r, zone, at);
        if (cur !== null && Number.isFinite(until))
          drawn.next = { index: shownAt(r, zone, until).index, until };
      }
    }
    if (claim?.override_id !== drawn.claim?.override_id || shown === null) drawn.claim = null;
    if (drawn.next !== null && now >= drawn.next.until) drawn.next = null;
    const { index } = drawn.next ?? shownAt(r, zone, now);
    return (index === null ? undefined : turnShown(r, index, state, now)) ?? idleOf(r, state);
  }

  private show(drawn: Drawn, shown: Choice, motion: Motion): void {
    this.redraw(drawn, shown, motion);
    const s = drawn.shown;
    const offline = this.host.offline?.() ?? false;
    drawn.slot?.classList.toggle(
      "canccu-is-stale",
      s !== null && (s.view.stale === true || (offline && s.dims)),
    );
  }

  /** Draws what the region shows now: a new thing fades in, new data for the same redraws it. */
  private redraw(drawn: Drawn, shown: Choice, motion: Motion): void {
    drawn.el.hidden = shown === "collapse";
    const next = shown === "collapse" ? null : shown;
    const templates = this.state?.theme.templates;
    const media = {
      sound: (this.state?.sound as { enabled?: unknown } | undefined)?.enabled === true,
      nowMs: this.host.serverNow(),
      reducedMotion: this.host.reducedMotion(),
    };
    // The media options belong in the comparison: when the zone's sound moves to another device,
    // a playing video or YouTube frame must be redrawn muted here (only one device sounds).
    const json =
      next === null
        ? ""
        : JSON.stringify([
            next.type,
            next.template,
            next.view,
            templates,
            media.sound,
            media.reducedMotion,
          ]);
    if (next?.key === drawn.shown?.key && json === drawn.json) return;
    const prior = drawn.shown?.key;
    const sameThing = next !== null && next.key === drawn.shown?.key && drawn.slot !== null;
    drawn.shown = next;
    drawn.json = json;
    if (sameThing) {
      // New data for what is already shown: redraw it in place, with no fade.
      const fresh = this.widgetOf(next, templates, media);
      drawn.slot?.replaceChildren(...fresh.childNodes);
      // Keep a fade still under way (`canccu-slot--in`, waiting for its images, and its content's
      // `--hold` and `--show`, slots.ts), or it pops in.
      if (drawn.slot !== null) {
        const fading = [...drawn.slot.classList].filter((c) => c.startsWith("canccu-slot--"));
        drawn.slot.className = `${fresh.className} canccu-is-active`;
        // The rows are new: the box's last fit (and its own "Other games" count) no longer holds.
        delete drawn.slot.dataset.rowsFit;
        delete drawn.slot.dataset.others;
        // The fit's key and page, and the header chips' key, only count rows and chips: new text
        // of the same count must be fitted and measured again.
        delete drawn.slot.dataset.fitKey;
        delete drawn.slot.dataset.fitPage;
        delete drawn.slot.dataset.chipsKey;
        drawn.slot.classList.add(...fading);
      }
      return;
    }
    const before = drawn.slot === null ? undefined : prior;
    const incoming = next === null ? null : this.widgetOf(next, templates, media);
    incoming?.classList.add("canccu-is-active");
    drawn.slot = incoming;
    const fade = fadeMs(motion, this.state?.display?.smoothness);
    enterSlot(drawn, incoming, fade, outFirst(before, next?.key));
  }

  /** A widget as drawn; one a claim brings is marked, so the look can frame it (mockup 04). */
  private widgetOf(
    shown: Shown,
    templates: unknown,
    media: Parameters<typeof drawWidget>[4],
  ): HTMLElement {
    const el = drawWidget(shown.type, shown.template, shown.view, templates, {
      ...(media ?? { sound: false, nowMs: Date.now() }),
      claimId: shown.key.startsWith("claim:") ? shown.key.slice(6).split(":")[0] : undefined,
      zone: this.state?.zone?.key ?? "",
    });
    if (shown.key.startsWith("claim:")) el.classList.add("canccu-is-claim");
    if (shown.transition !== undefined) el.classList.add(`canccu-step--${shown.transition}`);
    return el;
  }
}

/** What a takeover leaves drawn: the ticker (#780), the header (#948), neither (""). */
function keptBy(full: { keep_ticker?: true; keep_header?: true }): string {
  return [full.keep_ticker === true ? "ticker" : "", full.keep_header === true ? "header" : ""]
    .filter((x) => x !== "")
    .join(" ");
}
