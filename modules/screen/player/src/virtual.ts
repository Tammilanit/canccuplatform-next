/**
 * The virtual screen, `/screen/zones/<zone_key>` (contracts/screen.md, A zone for a session):
 * a zone drawn by the real player for a signed-in person, as a mirror of the zone, live over the
 * zone's own stream, with no heartbeat, so it never shows in device health. Studio's live view
 * and CI's screenshots load it (`?orientation=portrait` for a portrait screen); Studio's preview
 * frames it and posts it the state `POST …/preview` answered.
 */
import { call } from "./api.js";
import type { Answer, Fetch } from "./api.js";
import { frame, setClock } from "./frames.js";
import { secondTick } from "./second-tick.js";
import type { FrameText } from "./frames.js";
import { Live } from "./live.js";
import { Screen } from "./screen.js";
import { mountBehindStage } from "./stage.js";
import { isState } from "./state.js";
import type { ScreenState } from "./state.js";
import { backoffMs } from "./stream.js";
import { fontsSettled } from "./theme-sheets.js";

/** The longest a preview waits for its look before it answers: under the Studio's 8 s wait. */
export const PREVIEW_WAIT_MS = 6000;

/** What a framing Studio page posts to draw a preview instead of the live zone. */
export const PREVIEW_MESSAGE = "lanstage-screen-preview";
/**
 * The answer once the posted state is drawn, with the post's `id`: theming's Studio holds Publish
 * until its screen preview drew the draft, never on the frame's load alone (#551).
 */
export const PREVIEW_DRAWN = "lanstage-screen-preview-drawn";
/**
 * A live look from theming's Studio (theming's plan issue-784 D3, D21): token values the
 * organiser is changing, shown before the draft saves, and the preview's chips (how busy, the time
 * of day). The chips are only marked on the body; the stage (stage.ts) reads them in place of the
 * zone's hype and the clock's time of day (#787 D10).
 */
export const LIVE_MESSAGE = "lanstage-theme-live";
const LIVE_VAR = /^--lanstage-[a-z0-9-]{1,48}$/;
const LIVE_STATE = {
  scene: new Set(["quiet", "building", "live"]),
  daypart: new Set(["morning", "day", "late"]),
} as const;

export interface VirtualEnv {
  fetch: Fetch;
  root: HTMLElement;
  bundle: string;
  zone: string;
  portrait: boolean;
  reload(): void;
  reducedMotion: () => boolean;
  now?: () => number;
  random?: () => number;
}

const ANSWERS: Record<number, FrameText> = {
  401: {
    title: "Sign in to see this zone",
    lines: ["Sign in to the event's admin in this browser, then reload this page."],
  },
  403: {
    title: "No access to this zone",
    lines: ["Seeing a zone's screens needs the right to read the event's screens."],
  },
  404: { title: "No such zone", lines: ["This event has no zone with this key."] },
};

export class VirtualScreen {
  readonly live: Live;
  private readonly screen: Screen;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Stops the header clock's tick. */
  private clockTimer: (() => void) | undefined;
  private failures = 0;
  private previewing = false;
  private readonly now: () => number;
  private readonly statePath: string;

  constructor(private readonly env: VirtualEnv) {
    this.now = env.now ?? Date.now;
    const query = env.portrait ? "?orientation=portrait" : "";
    const base = `/api/screen/zones/${encodeURIComponent(env.zone)}`;
    this.statePath = `${base}/state${query}`;
    this.live = new Live({
      fetch: env.fetch,
      root: env.root,
      bundle: env.bundle,
      paths: { state: this.statePath, stream: `${base}/stream${query}`, heartbeat: false },
      // A deleted zone answers 404 from then on: say so, rather than retry with its old content.
      refuses: new Set([404]),
      reload: () => {
        env.reload();
      },
      now: this.now,
      random: env.random ?? Math.random,
      show: (state) => {
        this.draw(state);
      },
      settle: (answer) => {
        this.settle(answer);
      },
    });
    this.screen = new Screen({
      serverNow: () => this.live.heartbeat.serverNow(),
      offline: () => this.live.offline,
      reducedMotion: env.reducedMotion,
    });
  }

  async start(): Promise<void> {
    // A frame's header has a date and a clock, as on a kiosk (Player's): set and kept going here.
    // Just after each whole second of the server's time, as the screen's countdowns (#1100).
    this.clockTimer ??= secondTick(
      () => this.live.heartbeat.serverNow(),
      () => {
        this.clock();
      },
    );
    if (this.env.root.firstElementChild === null) {
      this.show({ title: "Connecting…", lines: ["Reading the zone's screens."] });
    }
    this.settle(await call(this.env.fetch, "GET", this.statePath));
  }

  /** A state posted by the framing page (same origin only): drawn as is, the live zone let go. */
  preview(event: MessageEvent, parent: unknown, origin: string): void {
    const data = event.data as { type?: unknown; state?: unknown; id?: unknown } | null;
    if (event.source !== parent || event.origin !== origin) return;
    if (data?.type === LIVE_MESSAGE) {
      this.liveLook(event.data as { vars?: unknown; state?: unknown });
      return;
    }
    if (data?.type !== PREVIEW_MESSAGE || !isState(data.state)) return;
    this.previewing = true;
    clearTimeout(this.timer);
    this.live.stop();
    const stateMs = Date.parse(data.state.time);
    if (!Number.isNaN(stateMs)) this.live.heartbeat.offsetMs = stateMs - this.now();
    const look = this.live.setTheme(data.state.theme);
    this.mount(this.screen.draw(data.state));
    this.screen.start();
    // Answered once the look's sheets and fonts are in and the boxes measured under them (#900
    // C): the Studio lets Publish go on this answer, so it must mean the frame shows the draft.
    const id = data.id ?? null;
    const source = event.source as Window;
    // One deadline for the sheets and the fonts together: each may wait SHEET_WAIT_MS, and the
    // two in a row passed the Studio's 8 s wait, which then showed its sample screen.
    void Promise.race([
      look.then(() => fontsSettled(this.env.root.ownerDocument)),
      new Promise<void>((resolve) => setTimeout(resolve, PREVIEW_WAIT_MS)),
    ]).then(() => {
      this.screen.tick();
      source.postMessage({ type: PREVIEW_DRAWN, id }, origin);
    });
  }

  /** Only the platform's custom properties, as strings or null to take one back. */
  private liveLook(data: { vars?: unknown; state?: unknown }): void {
    const style = this.env.root.ownerDocument.documentElement.style;
    if (typeof data.vars === "object" && data.vars !== null) {
      for (const [name, value] of Object.entries(data.vars)) {
        if (!LIVE_VAR.test(name)) continue;
        if (value === null) style.removeProperty(name);
        else if (typeof value === "string" && value.length <= 200) style.setProperty(name, value);
      }
    }
    const state = typeof data.state === "object" && data.state !== null ? data.state : {};
    for (const key of ["scene", "daypart"] as const) {
      const value = (state as Record<string, unknown>)[key];
      if (typeof value === "string" && LIVE_STATE[key].has(value)) {
        this.env.root.dataset[key === "scene" ? "lanstageScene" : "lanstageDaypart"] = value;
      }
    }
  }

  private settle(answer: Answer): void {
    if (this.previewing) return;
    if (answer.status === 200 && isState(answer.body)) {
      this.failures = 0;
      this.live.play(answer.body);
      this.draw(answer.body);
      return;
    }
    this.live.stop();
    this.screen.stop();
    const known = ANSWERS[answer.status];
    if (known !== undefined) {
      this.show(known);
      return;
    }
    this.failures += 1;
    const ms = backoffMs(this.failures, 2000, this.env.random ?? Math.random);
    this.show({
      title: "Connecting…",
      lines: ["The event's server does not answer yet."],
      foot: `Trying again in ${Math.ceil(ms / 1000)} s`,
    });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.start(), ms);
  }

  private draw(state: ScreenState): void {
    if (this.previewing) return;
    this.mount(this.screen.draw(state));
    this.screen.start();
  }

  private show(text: FrameText): void {
    this.mount(frame("unknown", { ...text, event: null }));
    this.clock();
  }

  /** A shown frame's date and clock, on the server's time once a state has set the offset. */
  private clock(): void {
    setClock(this.env.root, this.live.heartbeat.serverNow(), this.live.state?.tenant.time_zone);
  }

  /** As the kiosk's: the screen keeps its layout between states, and the offline mark stays. */
  private mount(node: HTMLElement): void {
    mountBehindStage(this.env.root, node, ".lanstage-offline-marker");
  }
}
