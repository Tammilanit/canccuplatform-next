/**
 * The bundle's entry: the loader pages run this as their one script. `<body data-page>` says
 * which page: the kiosk (`/screen/`), a zone's virtual screen (`/screen/zones/<key>`) or the
 * kiosk check (`/screen/check`). Only the kiosk keeps state offline: a virtual screen is a
 * person's browser, whose cache must never become a kiosk's last screen.
 */
import "./player.css";
import "./screen.css";
import "./widgets.css";
import "./games.css";
import "./pops.css";
import "./tourney-card.css";
import "./show.css";
import "./logo.css";
import "./rail.css";
import "./food.css";
import "./food-ticker.css";
import "./food-arrived.css";
import "./timeline.css";
import "./timeline-cols.css";
import "./timeline-stair.css";
import "./lower-third.css";
import "./claims.css";
import "./overlay.css";
import "./cues.css";
import "./layouts.css";
import "./dashboard.css";
import "./wall.css";
import "./hero-fill.css";
import "./motion.css";
import "./change-glow.css";
import "./stage.css";
import "./stage-looks.css";
import "./stage-backdrop.css";
import "./scene.css";
import "./director.css";
import "./graphs.css";
import "./graph-heat.css";
import "./box-fill.css";
import "./sparse-lists.css";
import "./box-wide.css";
import "./hero.css";
import "./hero-sting.css";
// After hero.css: the tournament draws its claim its own way, not as the centred block.
import "./tourney.css";
import "./tourney-live.css";
import "./tourney-window.css";
import "./tourney-window-scoring.css";
import "./tourney-window-teams.css";
import "./tourney-window-voice.css";
import "./tourney-window-now.css";
import "./tourney-window-live.css";
import "./tourney-moments.css";
import "./tourney-reveal.css";
import "./tourney-reveal-winner.css";
import "./tourney-reveal-awards.css";
import "./tourney-reveal-board.css";
import "./tourney-reveal-recap.css";
import "./tourney-finale.css";
import "./tourney-quiet.css";
import "./tourney-arc.css";
import "./drain.css";
import "./pop-print.css";
import "./fx.css";
import "./celebrate.css";
import "./poster.css";
import "./announce.css";
import "./announce-icons.css";
import "./announce-motion.css";
import "./announce-box.css";
import "./announce-strip.css";
import "./announce-beside.css";
import "./test-pattern.css";
import "./guards.css";
import "./type-scale.css";
import "./type-scale-roles.css";
import "./fit-cascade.css";
import "./trend.css";
import "./as-of.css";
import "./live-marks.css";
import "./header-chips.css";
import "./run-of-show.css";
import "./run-of-show-next.css";
import "./games-banner.css";
import "./hot-game.css";
import "./finals.css";
import "./finals-card.css";
import "./finals-card-fit.css";
import "./finals-champion.css";
import "./hot-game-follow.css";
import "./games-folded.css";
import "./games-who.css";
import "./polish.css";
import { audioSettled, unlockOnGesture } from "./audio.js";
import { BundleUpdate } from "./bundle-update.js";
import type { Memory } from "./bundle-update.js";
import { CheckPage } from "./check.js";
import { OfflineStore } from "./offline.js";
import { Player } from "./player.js";
import { VirtualScreen } from "./virtual.js";
import { setLanguage } from "./words.js";

const body = document.body;
// The event's language as the server served the page (src/player.ts): the frames before the first
// state, the pairing page among them, speak it (#1606).
setLanguage(document.documentElement.lang);
const bundle = body.dataset.bundle ?? "dev";
const fetchFn = (input: string, init?: RequestInit): Promise<Response> => fetch(input, init);
const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;
// Neither exists outside a secure context (the plain-http IP-mode stack).
const worker = "serviceWorker" in navigator ? navigator.serviceWorker : undefined;
const caches = "caches" in globalThis ? globalThis.caches : undefined;

/** The tab's storage, which a reload keeps; reading it throws where the browser forbids it. */
function tabMemory(): Memory | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

if (body.dataset.page === "zone") {
  const zone = new VirtualScreen({
    fetch: fetchFn,
    root: body,
    bundle,
    zone: body.dataset.zone ?? "",
    portrait: new URLSearchParams(location.search).get("orientation") === "portrait",
    reload: () => {
      location.reload();
    },
    reducedMotion,
  });
  addEventListener("message", (event) => {
    zone.preview(event, parent === window ? undefined : parent, location.origin);
  });
  void zone.start();
} else if (body.dataset.page === "check") {
  void new CheckPage({
    fetch: fetchFn,
    root: body,
    viewport: () => ({
      width: innerWidth,
      height: innerHeight,
      dpr: devicePixelRatio,
    }),
    offline: () => ({
      available: worker !== undefined && caches !== undefined,
      active: worker?.controller != null,
    }),
  }).start();
} else {
  const offline = new OfflineStore({ caches, worker, origin: location.origin, now: Date.now });
  offline.register(bundle);
  unlockOnGesture(document);
  // The context made now has settled by the first heartbeat's `audio_unlocked`.
  void audioSettled();
  const player = new Player({
    fetch: fetchFn,
    nav: {
      hash: () => location.hash,
      // The transfer code is single use: drop it from the address, so a reload never sends it again.
      clearHash: () => {
        history.replaceState(null, "", location.pathname + location.search);
      },
      origin: () => location.origin,
      go: (url) => {
        location.assign(url);
      },
      reload: () => {
        location.reload();
      },
    },
    root: body,
    bundle,
    // The pairing and device cookies are `Secure`: plain http (not localhost) can never keep them.
    secure: () => isSecureContext,
    offline,
  });
  void player.start();
  // Only the kiosk updates itself: a virtual screen or a Studio preview never reloads on its own.
  new BundleUpdate({
    loaded: bundle,
    fetch: fetchFn,
    state: () => (player.live.running ? player.state : null),
    offline: () => player.live.offline,
    serverNow: () => player.live.heartbeat.serverNow(),
    now: Date.now,
    elapsed: () => performance.now(),
    memory: tabMemory(),
    reload: () => {
      location.reload();
    },
  }).start();
}
