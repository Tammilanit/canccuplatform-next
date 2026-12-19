/*
 * The layout guard in the screen preview (#1007): the screens' own checks (packages/ui's
 * layout-guard.js, which CI's guard run evaluates on every shipped theme) on the screen the preview
 * draws, listed under it before Publish. Each version the frame draws is looked at as it settles
 * and on its next turns, as its boxes rotate, and what any look found is listed. It only warns.
 */
import { layoutProblems, layoutSummary, screenStill } from "./layout-guard.js";

const notice = document.querySelector("[data-layout-guard]");
const list = document.querySelector("[data-layout-guard-list]");
const frame = document.querySelector("iframe[data-screen-preview]");
/* How often and how long a drawn version is looked at: a few of the boxes' turns (30–55 s). */
const EVERY_MS = 4000;
const FOR_MS = 120_000;

if (notice !== null && list !== null && frame !== null) {
  let found = new Map();
  let timer;
  let started = 0;
  /* The version being looked at: an older one's fonts wait starts no second check (#1258). */
  let drawing = 0;

  const stop = () => {
    clearInterval(timer);
    timer = undefined;
  };

  const show = () => {
    const lines = layoutSummary([...found.values()]);
    list.replaceChildren(
      ...lines.map((line) => {
        const li = document.createElement("li");
        li.textContent = line;
        return li;
      }),
    );
    notice.hidden = lines.length === 0;
    notice.dataset.checked = "1";
  };

  const look = () => {
    // Before the still check, so a screen that never settles is given up on too (#1258).
    if (Date.now() - started > FOR_MS) return stop();
    const doc = frame.contentDocument;
    // Only a still screen: mid-turn, two widgets lie over each other (screenStill says which).
    if (doc === null || !screenStill(doc)) return;
    for (const p of layoutProblems(doc)) found.set(`${p.check} ${p.box} ${p.element}`, p);
    show();
  };

  /* A new version drawn: what the last one broke no longer counts. Its fonts first. */
  const drawn = () => {
    found = new Map();
    stop();
    started = Date.now();
    const mine = (drawing += 1);
    const fonts = frame.contentDocument?.fonts.ready ?? Promise.resolve();
    void fonts.then(() => {
      if (mine !== drawing) return;
      look();
      timer = setInterval(look, EVERY_MS);
    });
  };

  /* Another page in the frame (another zone, or the sample screen when the zone's did not
     answer): nothing the last one broke counts, and nothing is looked at until it draws. */
  const loaded = () => {
    drawing += 1;
    stop();
    found = new Map();
    list.replaceChildren();
    notice.hidden = true;
    delete notice.dataset.checked;
  };

  frame.addEventListener("lanstage-screen-drawn", drawn);
  frame.addEventListener("load", loaded);
  // Drawn before this script ran.
  if (frame.dataset.drawn !== undefined) drawn();
}
