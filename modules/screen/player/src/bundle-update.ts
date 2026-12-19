/**
 * The kiosk's own update (contracts/screen.md, Offline, theming and the pinned bundle): when the
 * state names another bundle than the page loaded (a deploy, or a pin whose `reload` command never
 * arrived), the page reloads itself into it. Only the kiosk runs it (main.ts): the Studio's virtual
 * screen and its preview frames are a person's browser, which reloads when that person says so.
 *
 * It waits for a quiet moment, so a reload never cuts a claim short: no claim on any region, and a
 * turn of the rotation just changed (or nothing rotates, or a claim just ended), and still no claim
 * once the new bundle has answered. After 10 minutes online without one it reloads anyway: time
 * offline does not count, so a screen back online waits for a quiet moment too (#1119). It never
 * reloads while the page is offline, nor before the new bundle answers (the loader then names it
 * too), and it tries a version once per page load; the memory keeps that try across the reload, so
 * a page that comes back on the old bundle (the service worker's cached loader) leaves that version
 * alone for 10 minutes instead of looping.
 */
import { call } from "./api.js";
import type { Fetch } from "./api.js";
import { claimOf, claimShown } from "./claims.js";
import { shownAt } from "./rotation.js";
import type { Region, ScreenState } from "./state.js";

/** The longest the page waits for a quiet moment. */
export const LATEST_MS = 10 * 60_000;
/** How long a version just tried is left alone when the page came back without it. */
export const RETRY_AFTER_MS = 10 * 60_000;
/** How often an unreachable bundle is asked for again. */
export const PROBE_EVERY_MS = 60_000;
const CHECK_MS = 1000;
/** The memory's key: the version last tried and when (`{ version, at }`). */
export const TRIED_KEY = "lanstage-screen-bundle-tried";

/** What the page keeps across a reload: `sessionStorage` in the browser. */
export type Memory = Pick<Storage, "getItem" | "setItem">;

export interface UpdateHost {
  /** The bundle this page runs (`<body data-bundle>`). */
  loaded: string;
  fetch: Fetch;
  /** The state the screen plays now, or null while it plays none (pairing, a frame). */
  state(): ScreenState | null;
  /** The page has marked itself offline (live.ts). */
  offline(): boolean;
  /** The server's clock, on which claims and turns run. */
  serverNow(): number;
  /** This device's clock, which the memory keeps across a reload. */
  now(): number;
  /**
   * The time since the page loaded (`performance.now`), on which the waits run: a kiosk's clock
   * set back or forward never stops or hurries them (#1257).
   */
  elapsed(): number;
  memory: Memory | null;
  reload(): void;
}

/** A claim shows on some region: an announcement, a sting, a takeover, an overlay, a story. */
function claimed(state: ScreenState, now: number): boolean {
  return state.regions.some((r) => {
    const claim = claimOf(r.claim);
    return claim !== null && claimShown(claim, now) !== null;
  });
}

/**
 * When the rotating regions' turns end: it changes as a turn changes. The hero's, when it rotates,
 * since that is the change the room sees; "" when nothing rotates.
 */
function turnKey(state: ScreenState, now: number): string {
  const zone = state.zone?.key ?? "";
  const ends = (regions: Region[]): number[] =>
    regions.map((r) => shownAt(r, zone, now).until).filter(Number.isFinite);
  const hero = ends(state.regions.filter((r) => r.role === "hero"));
  return (hero.length > 0 ? hero : ends(state.regions)).join(",");
}

export class BundleUpdate {
  private timer: ReturnType<typeof setInterval> | undefined;
  /** The versions this page load has reloaded for. */
  private readonly tried = new Set<string>();
  private target: string | null = null;
  /** From when the target may be tried (`elapsed`): the 10 minutes count from here. */
  private since = 0;
  private probeAt = 0;
  private probing = false;
  /** When the page was first seen offline, while it is; null online. */
  private offlineSince: number | null = null;
  private turn: string | null = null;
  private wasClaimed = false;

  constructor(private readonly host: UpdateHost) {}

  start(): void {
    this.timer ??= setInterval(() => {
      this.check();
    }, CHECK_MS);
    this.check();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private check(): void {
    const state = this.host.state();
    const want = state?.bundle.version;
    if (state === null || !want || want === this.host.loaded || this.tried.has(want)) {
      this.target = null;
      return;
    }
    const now = this.host.elapsed();
    if (want !== this.target) {
      this.target = want;
      this.since = now + this.heldFor(want, this.host.now());
      this.probeAt = 0;
      this.turn = null;
      this.wasClaimed = false;
    }
    // Followed on every check, so a change is seen on the second it happens.
    const server = this.host.serverNow();
    const turn = turnKey(state, server);
    const turned = this.turn !== null && turn !== this.turn;
    this.turn = turn;
    const busy = claimed(state, server);
    const ended = this.wasClaimed && !busy;
    this.wasClaimed = busy;
    if (this.host.offline()) {
      this.offlineSince ??= now;
      return;
    }
    if (this.offlineSince !== null) {
      // The 10 minutes go on from where they stopped, not from before the page went offline.
      this.since += Math.max(0, now - Math.max(this.offlineSince, this.since));
      this.offlineSince = null;
    }
    if (now < this.since || now < this.probeAt || this.probing) return;
    const quiet = !busy && (turn === "" || turned || ended);
    const late = now - this.since >= LATEST_MS;
    if (quiet || late) void this.probe(want, now, late);
  }

  /** The new bundle answers (the server is reachable and keeps it): only then reload. */
  private async probe(want: string, now: number, late: boolean): Promise<void> {
    this.probing = true;
    const path = `/screen/b/${encodeURIComponent(want)}/player.js`;
    const answer = await call(this.host.fetch, "HEAD", path);
    this.probing = false;
    if (answer.status !== 200) {
      this.probeAt = now + PROBE_EVERY_MS;
      return;
    }
    // The state may have moved on while the probe was out (a pin put back).
    const state = this.host.state();
    if (state?.bundle.version !== want || this.host.offline()) return;
    // A claim that began while the probe was out is waited for: its end is the next quiet moment,
    // which check() sees. Only the 10 minutes' ceiling reloads through a claim.
    if (!late && claimed(state, this.host.serverNow())) return;
    this.tried.add(want);
    try {
      const at = this.host.now();
      this.host.memory?.setItem(TRIED_KEY, JSON.stringify({ version: want, at }));
    } catch {
      // A refused store loses only the guard across the reload, never the reload.
    }
    this.host.reload();
  }

  /**
   * How long the memory still holds `want` back: the page came back from trying it lately. The
   * memory outlives the page, so it keeps the device's clock (`wall`).
   */
  private heldFor(want: string, wall: number): number {
    try {
      const raw = this.host.memory?.getItem(TRIED_KEY);
      const tried = JSON.parse(raw ?? "null") as { version?: unknown; at?: unknown } | null;
      if (tried?.version !== want || typeof tried.at !== "number") return 0;
      return tried.at <= wall && wall < tried.at + RETRY_AFTER_MS
        ? tried.at + RETRY_AFTER_MS - wall
        : 0;
    } catch {
      return 0;
    }
  }
}
