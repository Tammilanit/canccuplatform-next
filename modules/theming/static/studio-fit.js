/*
 * The fit check of an imported package (#1592; contracts/theming.md, The theme package): while
 * the page says the draft waits for it (`data-fit-check="pending"`), the draft is drawn as the
 * screen preview draws it (studio-previews.js), in frames at the sizes CI's layout guard run uses,
 * and the screens' own `cut` and `clipped` checks (packages/ui's layout-guard.js) look at each as
 * its boxes turn. What they found is stored for this draft version (`PUT …/draft/fit`), which
 * Publish needs clean. The frames are drawn whole and kept out of sight.
 */
import { layoutProblems, screenStill } from "./layout-guard.js";

const SIZES = [
  [1920, 1080],
  [2560, 1440],
  [1080, 1920],
];
const CHECKS = new Set(["cut", "clipped"]);
/* How long a frame may take to draw, and how often and how long its boxes are looked at as they
   turn: a few looks over the first turns, as the studio's own guard does (studio-guard.js). */
const DRAW_MS = 20_000;
const EVERY_MS = 3000;
const LOOKS = 3;

const preview = window.lanstageStudioPreview;
const root = document.querySelector(".lanstage-studio");
const screenFrame = document.querySelector("iframe[data-screen-preview]");
/** The draft version being checked: a redraw of the same version starts no second check. */
let checking;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sizeOf = ([w, h]) => `${w} × ${h}`;

function frameAt([w, h]) {
  const frame = document.createElement("iframe");
  frame.className = "lanstage-studio-fit-frame";
  frame.width = String(w);
  frame.height = String(h);
  frame.title = `Fit check at ${sizeOf([w, h])}`;
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  document.body.append(frame);
  return frame;
}

const loaded = (frame, src) =>
  new Promise((resolve) => {
    frame.addEventListener("load", resolve, { once: true });
    frame.src = src;
  });

/** Resolves once the frame says it drew the state posted with `id`; false after DRAW_MS. */
const drawnBy = (frame, id) =>
  new Promise((resolve) => {
    const done = (ok) => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(ok);
    };
    const onMessage = (event) => {
      if (event.source !== frame.contentWindow || event.origin !== location.origin) return;
      if (event.data?.type === preview.DRAWN_MESSAGE && event.data.id === id) done(true);
    };
    const timer = setTimeout(() => done(false), DRAW_MS);
    window.addEventListener("message", onMessage);
  });

/*
 * The draft drawn in `frame` at `size`: the zone's real player, else the Studio's sample, as the
 * screen preview falls back to it (studio-previews.js) where the zone's state can't be read or the
 * player doesn't answer; without the sample the check would never end and Publish never come.
 */
async function draw(frame, size, zone) {
  if (zone !== undefined && (await drawZone(frame, size, zone))) return;
  await loaded(frame, screenFrame.dataset.fallbackSrc);
}

/** Whether the zone's player drew the draft in `frame` at `size`. */
async function drawZone(frame, size, zone) {
  const q = size[1] > size[0] ? "?orientation=portrait" : "";
  const state = await preview.readJson(`/api/screen/zones/${zone}/state${q}`);
  const drafted = Array.isArray(state?.regions) ? preview.withDraft(state) : undefined;
  if (drafted === undefined) return false;
  await loaded(frame, `/screen/zones/${zone}${q}`);
  const id = `fit-${sizeOf(size)}`;
  const drawn = drawnBy(frame, id);
  frame.contentWindow.postMessage(
    { type: preview.PREVIEW_MESSAGE, state: drafted, id },
    location.origin,
  );
  return drawn;
}

/*
 * What the guard's cut and clipped checks find in `frame` over a few of its boxes' turns; undefined
 * when no look saw a still screen with a layout, which checked nothing and so passes nothing.
 */
async function look(frame, size) {
  const doc = frame.contentDocument;
  await doc?.fonts.ready;
  const found = new Map();
  let still = 0;
  for (let i = 0; still < LOOKS && i < LOOKS * 4; i += 1) {
    await sleep(EVERY_MS);
    // Mid-turn, two widgets lie over each other: only a still screen is looked at.
    if (doc?.querySelector(".lanstage-layout") == null || !screenStill(doc)) continue;
    still += 1;
    for (const p of layoutProblems(doc)) {
      if (!CHECKS.has(p.check)) continue;
      found.set(`${p.check} ${p.box} ${p.element}`, {
        check: p.check,
        size: sizeOf(size),
        box: cut(p.name, 80),
        detail: cut(`${p.element}: ${p.detail}`, 200),
      });
    }
  }
  return still === 0 ? undefined : [...found.values()];
}

/** At most `n` code points, so the cut never halves an emoji. */
const cut = (text, n) => Array.from(text).slice(0, n).join("");

function say(words) {
  const el = document.querySelector('[data-fit-check="pending"] [data-fit-say]');
  if (el !== null) el.textContent = words;
}

async function check(version) {
  const zones = (await preview.readJson("/api/screen/zones"))?.zones;
  const zone = Array.isArray(zones)
    ? encodeURIComponent((zones.find((z) => z.key === "main") ?? zones[0])?.key ?? "")
    : "";
  say(`Checking its text and glows at ${SIZES.map(sizeOf).join(", ")}…`);
  // The sizes side by side: one after the other, the check would keep Publish waiting three times as long.
  const found = await Promise.all(
    SIZES.map(async (size) => {
      const frame = frameAt(size);
      try {
        await draw(frame, size, zone === "" ? undefined : zone);
        return await look(frame, size);
      } finally {
        frame.remove();
      }
    }),
  );
  const missed = SIZES.filter((_, i) => found[i] === undefined);
  if (missed.length > 0) {
    say(
      `The screen at ${missed.map(sizeOf).join(" and ")} did not draw, so the theme is not checked yet. Reload the page to try again.`,
    );
    return;
  }
  const problems = found.flat();
  if (checking !== version) return;
  const res = await fetch("/api/theming/draft/fit", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ draft_version: version, problems: problems.slice(0, 50) }),
  }).catch(() => undefined);
  // Another version meanwhile: its own redraw starts its own check.
  if (res?.status === 409) return;
  if (res?.ok !== true) {
    say("The check could not be saved. Reload the page to check again.");
    return;
  }
  const draft = await res.json();
  showResult(draft.fit_check);
}

/** The stored result, drawn as the page draws it (studio-column.ts, fitNotice). */
function showResult(fit) {
  const notice = document.querySelector('[data-fit-check="pending"]');
  if (notice === null || fit === null) return;
  if (fit.state === "passed") {
    notice.remove();
  } else {
    notice.dataset.fitCheck = "failed";
    notice.classList.replace("lanstage-notice--info", "lanstage-notice--down");
    notice.querySelector(".lanstage-notice__title").textContent =
      "The imported theme cuts text or glows";
    const list = document.createElement("ul");
    list.className = "lanstage-studio-problems";
    for (const p of fit.problems) {
      const li = document.createElement("li");
      li.textContent = `${p.box} at ${p.size}: ${p.detail}`;
      list.append(li);
    }
    say("It can't be published like this. Fix it in the package, then import the package again.");
    notice.querySelector("[data-fit-say]").before(list);
  }
  document.dispatchEvent(new Event("lanstage-studio-fit"));
}

function start() {
  const notice = document.querySelector('[data-fit-check="pending"]');
  if (notice === null || preview === undefined || screenFrame === null || root === null) return;
  const version = Number(notice.dataset.fitVersion);
  if (checking === version) return;
  checking = version;
  void check(version);
}

document.addEventListener("lanstage-studio-redraw", start);
start();
