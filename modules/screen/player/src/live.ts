/**
 * A screen that plays: its push stream, heartbeat, offline mark and commands. It keeps the state
 * current and hands every new one to the player to draw; an answer about the device (401, 403,
 * 409, and any the host names) goes back to the player, which leaves playing for its frame.
 */
import { call, isDeviceAnswer } from "./api.js";
import { audioUnlocked } from "./audio.js";
import type { Answer, Fetch } from "./api.js";
import { clockText, identifyCard, keepSafetyLast, offlineMark } from "./frames.js";
import { Heartbeat } from "./heartbeat.js";
import { secondTick } from "./second-tick.js";
import { applyPatch, isState } from "./state.js";
import type { ScreenState } from "./state.js";
import { SoundPlayer } from "./sound.js";
import { testPattern } from "./test-pattern.js";
import { setThemeSheets } from "./theme-sheets.js";
import type { SoundState } from "./sound.js";
import { STREAM_PATH, StreamClient } from "./stream.js";
import { say } from "./words.js";
import type { SseMessage } from "./sse.js";

export const STATE_PATH = "/api/screen/device/state";
/** Without a stream this long, the page marks itself offline (contracts/screen.md, Offline). */
export const OFFLINE_AFTER_MS = 10_000;
/** After three failed connects the state is polled this often while the stream keeps retrying. */
export const POLL_MS = 10_000;
const IDENTIFY_MS = 15_000;
const PATCHES = new Set(["widget", "region", "ticker", "theme"]);

export interface LiveHost {
  fetch: Fetch;
  /** A device's paths by default; the virtual screen reads a zone's, and sends no heartbeat. */
  paths?: { state: string; stream: string; heartbeat: boolean };
  /** The stream is open, or said something: the page is online now (for the offline store). */
  seen?(): void;
  /** `<body>`: it carries `lanstage-is-offline`, the offline mark and the identify card or test pattern. */
  root: HTMLElement;
  bundle: string;
  reload(): void;
  now: () => number;
  random: () => number;
  /** A new state to draw (whole, or after a push changed part of it). */
  show(state: ScreenState): void;
  /** A whole-state answer, or one about the device, for the player to act on. */
  settle(answer: Answer): void;
  /**
   * Answers that end the stream besides the device's (401, 403, 409): the virtual screen's 404
   * for a zone that is gone, which no retry brings back.
   */
  refuses?: ReadonlySet<number>;
}

export class Live {
  state: ScreenState | null = null;
  running = false;
  /** The page carries `lanstage-is-offline` now; the screen dims what the server keeps. */
  offline = false;
  readonly heartbeat: Heartbeat;
  private readonly sound: SoundPlayer;
  private readonly stream: StreamClient;
  private streamOpen = false;
  private offlineTimer: ReturnType<typeof setTimeout> | undefined;
  private pollTimer: ReturnType<typeof setInterval> | undefined;
  private overlay: HTMLElement | null = null;
  private lastTime = "";
  private readonly paths: NonNullable<LiveHost["paths"]>;
  private readonly refuses: (status: number) => boolean;

  constructor(private readonly host: LiveHost) {
    this.paths = host.paths ?? { state: STATE_PATH, stream: STREAM_PATH, heartbeat: true };
    this.refuses = (status) => isDeviceAnswer(status) || (host.refuses?.has(status) ?? false);
    this.stream = new StreamClient(
      host.fetch,
      {
        open: () => {
          this.streamOpen = true;
          this.online();
          host.seen?.();
        },
        message: (m) => {
          host.seen?.();
          this.onMessage(m);
        },
        lost: () => {
          this.streamOpen = false;
          this.armOffline();
        },
        failed: (count) => {
          this.armOffline();
          if (count >= 3) this.startPolling();
        },
        refused: (answer) => {
          host.settle(answer);
        },
      },
      host.random,
      this.paths.stream,
      this.refuses,
    );
    this.heartbeat = new Heartbeat(
      host.fetch,
      () => ({
        state_version: this.state?.state_version ?? 0,
        bundle_version: host.bundle,
        theme_revision: this.state?.theme.revision ?? 0,
        audio_unlocked: audioUnlocked(),
        viewport: { width: window.innerWidth || 1, height: window.innerHeight || 1 },
        claims_sounded: this.sound.played(),
      }),
      (answer) => {
        host.settle(answer);
      },
      host.now,
      host.random,
    );
    this.sound = new SoundPlayer({
      serverNow: () => this.heartbeat.serverNow(),
      audio: (src) => new Audio(src),
    });
  }

  /**
   * Take a state: the first one starts the stream and the heartbeat. `offlineSince` marks a state
   * from the offline store (a cold boot without the uplink): its time is not the server's now, and
   * the page has been offline since it last heard from the server.
   */
  play(state: ScreenState, offlineSince?: number): void {
    this.state = state;
    // Until a heartbeat is answered, the state's own time is the best guess at the server's clock
    // (contracts/screen.md, Motion and burn-in drift).
    // A patched state keeps the time of the whole state it came from, so only a new time counts:
    // else every patch would set the clock back to that state's time.
    const stateMs = Date.parse(state.time);
    const fresh = state.time !== this.lastTime && offlineSince === undefined;
    this.lastTime = state.time;
    if (fresh && !this.heartbeat.synced && !Number.isNaN(stateMs)) {
      this.heartbeat.offsetMs = stateMs - this.host.now();
    }
    void this.setTheme(state.theme);
    // A state from the offline store is old news: its sound is not this moment's.
    if (offlineSince === undefined) this.sound.take(state.sound as SoundState | undefined);
    if (this.running) return;
    this.running = true;
    this.streamOpen = false;
    this.armOffline(offlineSince);
    this.stream.start();
    if (this.paths.heartbeat) this.heartbeat.start();
  }

  stop(): void {
    this.running = false;
    this.streamOpen = false;
    this.stream.stop();
    this.heartbeat.stop();
    this.online();
  }

  private onMessage(m: SseMessage): void {
    let data: unknown;
    try {
      data = JSON.parse(m.data);
    } catch {
      return;
    }
    if (m.event === "state") {
      if (isState(data)) this.take(data);
    } else if (m.event === "command") {
      this.command(data as { command?: string; expires_at?: string });
    } else if (PATCHES.has(m.event) && this.state !== null) {
      const next = applyPatch(this.state, m.event, data as Parameters<typeof applyPatch>[2]);
      if (next === null) void this.reread();
      else this.take(next);
    }
  }

  /**
   * A pushed state becomes the current one here, not in the host: the next patch builds on it,
   * and a theme patch reaches the page's CSS, whichever host draws it.
   */
  private take(state: ScreenState): void {
    this.play(state);
    this.host.show(state);
  }

  /**
   * Read the whole state again. Only a state or an answer about the device changes what the page
   * shows: a server error keeps the last state on screen, as an outage does.
   */
  private async reread(): Promise<void> {
    const answer = await call(this.host.fetch, "GET", this.paths.state);
    if (!this.running) return;
    if (answer.status === 200 || this.refuses(answer.status)) this.host.settle(answer);
  }

  private command(data: { command?: string; expires_at?: string }): void {
    const expires = Date.parse(data.expires_at ?? "");
    if (!Number.isNaN(expires) && expires < this.heartbeat.serverNow()) return;
    if (data.command === "reload") this.host.reload();
    else if (data.command === "identify" && this.state !== null) {
      const s = this.state;
      this.showCard(identifyCard(s.device.name, s.zone?.name ?? null, this.host.bundle));
    } else if (data.command === "test_pattern" && this.state !== null) {
      this.showCard(testPattern(this.state.device.name, innerWidth, innerHeight));
    }
  }

  /** Identify's card or the test pattern, over the page for 15 s; a new one replaces it. */
  private showCard(card: HTMLElement): void {
    this.overlay?.remove();
    const until = this.host.now() + IDENTIFY_MS;
    this.overlay = card;
    this.host.root.append(card);
    keepSafetyLast(this.host.root);
    const left = card.querySelector(".lanstage-identify__left, .lanstage-test-pattern__left");
    const end = (): void => {
      stop();
      clearTimeout(ends);
      card.remove();
      if (this.overlay === card) this.overlay = null;
    };
    const step = (): void => {
      const ms = until - this.host.now();
      if (ms <= 0 || this.overlay !== card) end();
      else if (left !== null)
        left.textContent = say("frame.seconds_left", { n: Math.ceil(ms / 1000) });
    };
    // The card goes when its time is up; "N s left" changes on each of its seconds.
    const ends = setTimeout(end, IDENTIFY_MS);
    const stop = secondTick(() => this.host.now() - until, step);
    step();
  }

  private armOffline(offlineSince?: number): void {
    if (this.offlineTimer !== undefined || this.streamOpen || !this.running) return;
    const since = offlineSince ?? this.heartbeat.serverNow();
    this.offlineTimer = setTimeout(() => {
      if (this.streamOpen || !this.running) return;
      const root = this.host.root;
      this.offline = true;
      root.classList.add("lanstage-is-offline");
      root.querySelector(".lanstage-offline-marker")?.remove();
      root.append(offlineMark(clockText(since, this.state?.tenant.time_zone)));
    }, OFFLINE_AFTER_MS);
  }

  private online(): void {
    clearTimeout(this.offlineTimer);
    this.offlineTimer = undefined;
    clearInterval(this.pollTimer);
    this.pollTimer = undefined;
    this.offline = false;
    this.host.root.classList.remove("lanstage-is-offline");
    this.host.root.querySelector(".lanstage-offline-marker")?.remove();
  }

  private startPolling(): void {
    if (this.pollTimer !== undefined) return;
    this.pollTimer = setInterval(() => {
      void this.reread();
    }, POLL_MS);
  }

  /** The look's sheets (theme-sheets.ts); resolves once the new ones are in place. */
  setTheme(theme: ScreenState["theme"]): Promise<void> {
    return setThemeSheets(theme);
  }
}
