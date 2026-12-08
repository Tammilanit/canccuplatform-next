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
    const doc = frame.contentDocument;
    // Only a still screen: mid-turn, two widgets lie over each other (screenStill says which).
    if (doc === null || !screenStill(doc)) return;
    for (const p of layoutProblems(doc)) found.set(`${p.check} ${p.box} ${p.element}`, p);
    show();
    if (Date.now() - started > FOR_MS) clearInterval(timer);
  };

  /* A new version drawn: what the last one broke no longer counts. Its fonts first. */
  const drawn = () => {
    found = new Map();
    clearInterval(timer);
    started = Date.now();
    const fonts = frame.contentDocument?.fonts.ready ?? Promise.resolve();
    void fonts.then(() => {
      look();
      timer = setInterval(look, EVERY_MS);
    });
  };

  frame.addEventListener("canccu-screen-drawn", drawn);
  // Drawn before this script ran.
  if (frame.dataset.drawn !== undefined) drawn();
}
