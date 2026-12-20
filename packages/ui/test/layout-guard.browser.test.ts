/// <reference lib="dom" />
/**
 * The screens' layout guard in Chromium (#1007): each rule fails on a screen drawn to break it and
 * passes on the same screen drawn well, and the Theme studio's lines say what breaks.
 */
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import { TYPE_STEPS, layoutProblems, layoutSummary, screenStill } from "../src/layout-guard.js";
import type { LayoutProblem } from "../src/layout-guard.js";
import { launch } from "./chromium.js";

const browser = await launch();
/** The guard as the page runs it: on its own document. */
const inPage: () => LayoutProblem[] = layoutProblems;

const CSS = `
  body { margin: 0; font: 400 28px/1.2 sans-serif; }
  .lanstage-layout { position: relative; width: 1920px; height: 1080px; }
  .lanstage-region { position: absolute; }
  .lanstage-widget { box-sizing: border-box; width: 100%; height: 100%; padding: 24px; overflow: hidden; }
  .lanstage-widget__title { margin: 0; font: 600 30px sans-serif; }
  .lanstage-widget__kicker { margin: 0; font: 600 30px sans-serif; }
  .lanstage-widget__name { display: block; white-space: nowrap; overflow: hidden; width: 300px; }
`;

/** A box at `left, top` of 600 × 400 showing a widget of `type` with `inner` as its content. */
const box = (id: string, left: number, top: number, type: string, inner: string, style = "") =>
  `<div class="lanstage-region lanstage-region--${id}" style="left:${String(left)}px;top:${String(top)}px;width:600px;height:400px"><div class="lanstage-widget lanstage-widget--${type} lanstage-is-active" style="${style}">${inner}</div></div>`;

const TOP =
  '<p class="lanstage-widget__title">Top games</p><strong class="lanstage-widget__name">Demo Game</strong>';
const GRAPH = '<p class="lanstage-widget__kicker">Online · 24 h</p><p>peak 230</p>';

async function problems(body: string, css = "", layoutClass = ""): Promise<LayoutProblem[]> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const page: Page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  try {
    await page.setContent(
      `<!doctype html><html><head><style>${CSS}${css}</style></head><body><div class="lanstage-layout ${layoutClass}">${body}</div></body></html>`,
    );
    return await page.evaluate(inPage);
  } finally {
    await page.close();
  }
}

const checks = (list: LayoutProblem[]) => list.map((p) => `${p.check} ${p.box}`);

describe.skipIf(browser === undefined)("the layout guard in Chromium", { timeout: 30_000 }, () => {
  afterAll(async () => {
    await browser?.close();
  });

  it("finds nothing on boxes drawn well", async () => {
    expect(await problems(box("top_games", 40, 40, "top_games", TOP) + box("online", 680, 40, "activity_graph", GRAPH))).toEqual([]);
  }); // prettier-ignore

  it("fails a glow its own clip cuts into a rectangle, and passes it with room or ellipsized (#1088)", async () => {
    const glowing = '<p class="lanstage-widget__title">Top games</p><strong class="lanstage-widget__game">Demo Game</strong>';
    const glow = ".lanstage-widget__game { display: block; width: 400px; text-shadow: 0 0 30px #f0f; }";
    expect(checks(await problems(box("top_games", 40, 40, "top_games", glowing), glow + ".lanstage-widget__game { overflow: hidden; }"))).toEqual(["clipped top_games"]);
    expect(await problems(box("top_games", 40, 40, "top_games", glowing), glow)).toEqual([]);
    expect(await problems(box("top_games", 40, 40, "top_games", glowing), glow + ".lanstage-widget__game { overflow: hidden; padding: 16px; }")).toEqual([]);
    const long = '<p class="lanstage-widget__title">Top games</p><strong class="lanstage-widget__name" style="text-overflow: ellipsis; text-shadow: 0 0 30px #f0f">ThisNickIsExactlyThirtyTwoChars!ThisNickIsExactlyThirtyTwoChars!</strong>';
    expect(checks(await problems(box("top_games", 40, 40, "top_games", long)))).not.toContain("clipped top_games");
  }); // prettier-ignore

  it("still reports a cut name beside an endless pseudo-element roll on the body", async () => {
    const long = '<p class="lanstage-widget__title">Top games</p><strong class="lanstage-widget__name">Demo Quest: The Long Winter Campaign</strong>';
    const roll = `body::before { content: ""; position: fixed; inset: 0; pointer-events: none; animation: roll 9s linear infinite; }
      @keyframes roll { from { transform: translateY(0); } to { transform: translateY(10px); } }`;
    const list = await problems(box("top_games", 40, 40, "top_games", long), roll);
    expect(checks(list)).toContain("cut top_games");
  }); // prettier-ignore

  it("fails a name cut with no …, and passes it cut with one", async () => {
    const long = '<p class="lanstage-widget__title">Top games</p><strong class="lanstage-widget__name">Demo Quest: The Long Winter Campaign</strong>';
    const cut = await problems(box("top_games", 40, 40, "top_games", long));
    expect(checks(cut)).toEqual(["cut top_games"]);
    expect(cut[0]?.element).toContain('lanstage-widget__name "Demo Quest');
    expect(cut[0]?.name).toBe("Top games");
    expect(await problems(box("top_games", 40, 40, "top_games", long), ".lanstage-widget__name { text-overflow: ellipsis; }")).toEqual([]);
    // A flex box draws no "…" whatever its text-overflow says (Arcade's names, #1006).
    const flex = ".lanstage-widget__name { text-overflow: ellipsis; display: flex; }";
    expect(checks(await problems(box("top_games", 40, 40, "top_games", long), flex))).toEqual(["cut top_games"]);
  }); // prettier-ignore

  it("passes a name its own clip ends in …, though its whole line would run past the box (#1088)", async () => {
    // The fit sweep's 32-character nick at the floor in a narrow box: the name's own clip hides
    // the rest of its line, so the box around it cuts nothing.
    const nick = '<p class="lanstage-widget__title">Cup standings</p><strong class="lanstage-widget__name" style="text-overflow: ellipsis">ThisNickIsExactlyThirtyTwoChars!ThisNickIsExactlyThirtyTwoChars!</strong>';
    expect(await problems(box("right_now", 40, 40, "leaderboard", nick))).toEqual([]);
    // Without its own clip the box around it does cut it.
    const bare = nick.replace('style="text-overflow: ellipsis"', 'style="overflow: visible"');
    expect(checks(await problems(box("right_now", 40, 40, "leaderboard", bare)))).toEqual(["cut right_now"]);
  }); // prettier-ignore

  it("fails a list with more than one name ending in …, and passes one (#1088, the cascade's L… columns)", async () => {
    const row = (name: string) => `<li><strong class="lanstage-widget__name" style="display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${name}</strong></li>`;
    const list = (names: string[]) => `<p class="lanstage-widget__title">Still missing</p><ul>${names.map(row).join("")}</ul>`;
    const nick = "ThisNickIsExactlyThirtyTwoChars!ThisNickIsExactlyThirtyTwoChars!";
    expect(await problems(box("right_now", 40, 40, "leaderboard", list([nick, "Nova", "Juno"])))).toEqual([]);
    const cut = await problems(box("right_now", 40, 40, "leaderboard", list([nick, `Kestrel${nick}`, "Juno"])));
    expect(checks(cut)).toEqual(["cut right_now"]);
    expect(cut[0]?.detail).toBe('2 items of one list end in "…"');
  }); // prettier-ignore

  it("fails a name a line clamp cuts across, with no …, and passes it clamped at its foot (#1023)", async () => {
    // Live, Synthwave at 2560: "World of Warcraft: F", one line cut mid-letter in a clamped box.
    const long = '<p class="lanstage-widget__title">Top games</p><strong class="lanstage-widget__name">Demo Quest: The Long Winter Campaign</strong>';
    const clamp = ".lanstage-widget__name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: clip; }";
    const across = await problems(box("top_games", 40, 40, "top_games", long), `${clamp} .lanstage-widget__name { white-space: nowrap; }`);
    expect(checks(across)).toEqual(["cut top_games"]);
    expect(across[0]?.detail).toContain("in a box of");
    // Wrapped, the clamp's own "…" ends a third line.
    const three = ".lanstage-widget__name { white-space: normal; width: 260px; }";
    expect(await problems(box("top_games", 40, 40, "top_games", long), `${clamp} ${three}`)).toEqual([]);
    // The lines a clamp hides are laid out past it, and drawn nowhere: no edge, no box they leave.
    const foot = `<p class="lanstage-widget__kicker">Info</p><p class="lanstage-widget__body" style="position:absolute;left:24px;top:320px;margin:0;width:260px">Teams to the stage desk to check in, then wait.</p>`;
    const one = ".lanstage-widget__body { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: clip; }";
    expect(await problems(box("rail", 40, 40, "announcement", foot, "position:relative;overflow:visible"), one)).toEqual([]);
  }); // prettier-ignore

  it("fails text that runs past its box's edge where nothing clips it (#1023)", async () => {
    // Live: an Info box's body ran over its bottom border ("check in.").
    const info = `<p class="lanstage-widget__kicker">Info</p><p style="position:absolute;left:24px;top:384px;margin:0">Teams to the stage desk to check in.</p>`;
    expect(checks(await problems(box("rail", 40, 40, "announcement", info, "position:relative;overflow:visible")))).toEqual(["outside rail"]);
  }); // prettier-ignore

  it("fails text a box around it cuts off at its foot", async () => {
    const tall = `<p class="lanstage-widget__title">Voice rooms</p><div style="height:60px;overflow:hidden"><p style="margin:0">Lobby</p><p style="margin:0">Match 3 · Team A</p><p style="margin:0">Match 3 · Team B</p></div>`;
    expect(checks(await problems(box("voice", 40, 40, "voice_rooms", tall)))).toEqual(["cut voice"]);
    // A text whose own box hides its second line; a tall font standing over one line is no cut.
    const two = (height: number) => `<p class="lanstage-widget__title">Up next</p><p style="margin:0;width:200px;height:${String(height)}px;line-height:34px;overflow:hidden">Demo Game Cup, semis</p>`;
    expect(checks(await problems(box("hero", 40, 40, "countdown", two(34))))).toEqual(["cut hero"]);
    expect(await problems(box("hero", 40, 40, "countdown", two(68)))).toEqual([]);
  }); // prettier-ignore

  it("fails content out of its box and off the screen", async () => {
    const out = `<p class="lanstage-widget__title">Right now</p><p style="position:absolute;left:640px;top:200px;margin:0">218 online</p>`;
    expect(checks(await problems(box("right_now", 40, 40, "stats", out, "overflow:visible")))).toEqual(["outside right_now"]);
    const card = await problems(box("right_now", 1700, 40, "stats", "<p>218</p>", "width:700px;overflow:visible"));
    expect(checks(card)).toContain("outside right_now");
  }); // prettier-ignore

  it("fails box headings that differ in font, size or weight, naming the odd box", async () => {
    const third = box("voice", 1320, 40, "voice_rooms", '<p class="lanstage-widget__title">Voice rooms</p>');
    const two = box("top_games", 40, 40, "top_games", TOP) + box("online", 680, 40, "activity_graph", GRAPH) + third;
    expect(await problems(two)).toEqual([]);
    const odd = await problems(two, ".lanstage-widget__kicker { font-size: 34px; }");
    expect(checks(odd)).toEqual(["headings online"]);
    expect(odd[0]?.name).toBe("Online · 24 h");
    expect(checks(await problems(two, ".lanstage-widget__kicker { font-family: monospace; }"))).toEqual(["headings online"]);
    expect(checks(await problems(two, ".lanstage-widget__kicker { font-weight: 400; }"))).toEqual(["headings online"]);
    // Live, #1023: Top games' heading stood lower in its box than the others in theirs.
    const low = await problems(two, ".lanstage-widget--top_games .lanstage-widget__title { margin-top: 22px; }");
    expect(checks(low)).toEqual(["headings top_games"]);
    expect(low[0]?.detail).toContain("px below");
    // A theme's tab around a heading (a pixel or two of padding) moves no heading.
    expect(await problems(two, ".lanstage-widget__kicker { padding-top: 2px; }")).toEqual([]);
  }); // prettier-ignore

  it("leaves a claim's card out of the headings: an announcement's title is its own size", async () => {
    const claim = `<div class="lanstage-region lanstage-region--rail" style="left:680px;top:40px;width:600px;height:400px"><div class="lanstage-widget lanstage-widget--announcement lanstage-is-claim lanstage-is-active"><p class="lanstage-widget__title" style="font-size:68px">Dinner</p></div></div>`;
    expect(await problems(box("top_games", 40, 40, "top_games", TOP) + claim)).toEqual([]);
    // Its label in a box is the box's heading (#1023: the Info box's label in another face).
    const label = claim.replace('<p class="lanstage-widget__title"', '<p class="lanstage-widget__kicker" style="font-family:monospace">Info</p><p class="lanstage-widget__title"');
    expect(checks(await problems(box("top_games", 40, 40, "top_games", TOP) + label))).toEqual(["headings rail"]);
  }); // prettier-ignore

  it("fails a header or box whose content runs to its edge", async () => {
    const header = (pad: string) => `<div class="lanstage-region lanstage-region--header" data-role="header" style="left:40px;top:40px;width:900px;height:70px"><div class="lanstage-widget lanstage-widget--logo lanstage-is-active" style="padding:${pad};display:flex;align-items:center"><p class="lanstage-widget__name" style="margin:0;width:auto">Demo Event</p></div></div>`;
    expect(await problems(header("0 24px"))).toEqual([]);
    const bare = await problems(header("0"));
    expect(checks(bare)).toEqual(["padding header"]);
    expect(layoutSummary(bare)).toEqual(["Content touches the edge of logo"]);
  }); // prettier-ignore

  it("fails turn marks over text or over each other", async () => {
    const marks = (bar: string, dot: string) => `<p class="lanstage-widget__title">Next up</p><p style="position:absolute;left:24px;top:330px;margin:0">Starts in 06:37</p><div class="lanstage-rotation" style="position:absolute;left:24px;right:24px;top:${bar}"><span class="lanstage-rotation__bar" style="position:absolute;left:0;width:400px;height:8px;background:#888"></span><span class="lanstage-rotation__dot" style="position:absolute;left:${dot};width:10px;height:10px;background:#888"></span><span class="lanstage-rotation__dot" style="position:absolute;left:520px;width:10px;height:10px;background:#888"></span></div>`;
    const hero = (bar: string, dot: string) => `<div class="lanstage-region lanstage-region--hero" data-role="hero" style="left:40px;top:40px;width:600px;height:400px"><div class="lanstage-widget lanstage-widget--countdown lanstage-is-active" style="position:relative">${marks(bar, dot)}</div></div>`;
    expect(await problems(hero("370px", "500px"))).toEqual([]);
    expect(checks(await problems(hero("345px", "500px")))).toEqual(["marks hero"]);
    expect(checks(await problems(hero("370px", "390px")))).toEqual(["marks hero"]);
  }); // prettier-ignore

  it("leaves text an endless animation moves along alone: a ticker's crawl", async () => {
    const crawl = `<div class="lanstage-region lanstage-region--ticker" data-role="ticker" style="left:40px;top:980px;width:1840px;height:70px"><div class="lanstage-widget lanstage-widget--ticker lanstage-is-active" style="padding:0 24px"><span class="t-crawl" style="display:inline-block;white-space:nowrap;animation:crawl 20s linear infinite">Pizza orders close at 20:00 · Lost and found at the info desk · Grand final on stage tonight · Pizza orders close at 20:00 · Lost and found at the info desk · Grand final on stage tonight</span></div></div>`;
    const css = "@keyframes crawl { from { transform: translateX(0); } to { transform: translateX(-50%); } }";
    expect(await problems(crawl, css)).toEqual([]);
    // The same line held still is cut.
    expect(checks(await problems(crawl.replace("animation:crawl 20s linear infinite", ""), css))).toEqual(["cut ticker"]);
  }); // prettier-ignore

  it("calls a screen still only once no box is mid-turn and no short animation runs", async () => {
    if (browser === undefined) throw new Error("the suite runs only with a browser");
    const page = await browser.newPage();
    const still: () => boolean = screenStill;
    try {
      const css = "@keyframes rise { from { transform: translateY(40px); } to { transform: none; } }";
      await page.setContent(`<style>${css}</style><div class="lanstage-slot--out"></div><div id="card"></div><div style="animation:rise 20s linear infinite">crawl</div><div style="animation:rise 60s linear">turn bar</div>`);
      expect(await page.evaluate(still)).toBe(false);
      await page.evaluate(() => document.querySelector(".lanstage-slot--out")?.remove());
      expect(await page.evaluate(still)).toBe(true);
      await page.evaluate(() => document.getElementById("card")?.setAttribute("style", "animation:rise 1.5s linear"));
      expect(await page.evaluate(still)).toBe(false);
      await expect.poll(() => page.evaluate(still), { timeout: 5000 }).toBe(true);
      // A short animation repeated for minutes runs as long as a glow: part of the screen (#1342).
      await page.evaluate(() => document.getElementById("card")?.setAttribute("style", "animation:rise 1s linear 200"));
      expect(await page.evaluate(still)).toBe(true);
    } finally {
      await page.close();
    }
  }); // prettier-ignore

  // #1030: every box text is a step of the type scale, in the box's unit.
  const sized = (px: number, id = "top_games", role = "") =>
    `<div class="lanstage-region lanstage-region--${id}"${role ? ` data-role="${role}"` : ""} style="left:0;top:0;width:900px;height:600px"><div class="lanstage-widget lanstage-widget--top_games lanstage-is-active" style="--lanstage-u:10px"><p class="lanstage-widget__title" style="font-size:40px">Top games</p><p style="font-size:${String(px)}px;margin:0">Demo Game</p></div></div>`;
  const scale = (list: LayoutProblem[]) => list.filter((p) => p.check === "scale");

  it("fails box text off the type scale, in the box's unit", async () => {
    const found = scale(await problems(sized(31)));
    expect(found.map((p) => p.box)).toEqual(["top_games"]);
    expect(found[0]?.detail).toMatch(/31 px, off the type scale/);
    // The Theme studio's preview says it in its notice (modules/theming studio-guard.js).
    expect(layoutSummary(found)).toEqual(["Text off the type scale in Top games"]);
  });

  it("passes every step of the scale", async () => {
    for (const px of [34, 40, 44, 55, 80, 160])
      expect(scale(await problems(sized(px)))).toEqual([]);
  });

  // #1248: the display step is the large hero's number and the milestone box's, no other box's.
  const number = (type: string, attrs = "") =>
    `<div class="lanstage-region lanstage-region--rail" style="left:0;top:0;width:900px;height:600px"><div class="lanstage-widget lanstage-widget--${type} lanstage-is-active"${attrs} style="--lanstage-u:10px"><p class="lanstage-widget__title" style="font-size:40px">Box</p><p class="lanstage-widget__big" style="font-size:160px;margin:0">1,000</p></div></div>`;

  it("passes a number at the display step in the milestone box and the large hero only", async () => {
    expect(scale(await problems(number("milestone")))).toEqual([]);
    expect(scale(await problems(number("countdown", " data-large")))).toEqual([]);
    const found = scale(await problems(number("stats")));
    expect(found.map((p) => p.detail)).toEqual(["its number is 160 px, the display step, which only the large hero and the milestone box take"]); // prettier-ignore
  });

  it("leaves full-screen claims, overlays, the stage and Ambient off the scale", async () => {
    for (const role of ["full", "overlay", "backdrop"])
      expect(scale(await problems(sized(31, "_x", role)))).toEqual([]);
    expect(scale(await problems(sized(31), "", "lanstage-layout--ambient"))).toEqual([]);
  });

  // #1256: a hero claim drawn at hero size keeps its own sizes on purpose; no theme could fix it.
  const heroClaim = (type: string) =>
    `<div class="lanstage-region lanstage-region--hero" data-role="hero" style="left:0;top:0;width:900px;height:600px"><div class="lanstage-widget lanstage-widget--${type} lanstage-is-claim lanstage-is-active" style="--lanstage-u:10px"><p style="font-size:230px;margin:0">GO</p></div></div>`; // prettier-ignore

  it("leaves the hero claims that keep their own large sizes off the scale", async () => {
    for (const type of ["sting", "title_card", "photo", "qr", "countdown", "tournament"])
      expect(scale(await problems(heroClaim(type))), type).toEqual([]);
  });

  // #1265: the hot game in the hero draws its frames' sizes (r6-01, r6-02), claimed or not; in
  // any other box it keeps to the scale.
  it("leaves the hot game in the hero off the scale, and holds it to the scale in a box", async () => {
    expect(scale(await problems(heroClaim("hot_game")))).toEqual([]);
    expect(scale(await problems(heroClaim("hot_game").replace(" lanstage-is-claim", "")))).toEqual(
      [],
    );
    const inBox = heroClaim("hot_game").replace(/hero/g, "rail");
    expect(scale(await problems(inBox))).toHaveLength(1);
  });

  it("still holds a hero announcement, which steps on the scale, to it", async () => {
    expect(scale(await problems(heroClaim("announcement")))).toHaveLength(1);
  });

  it("checks no size where the box has no unit (a page that is not a screen)", async () => {
    expect(scale(await problems(box("top_games", 0, 0, "top_games", TOP)))).toEqual([]);
  });

  it("repeats TYPE_STEPS inside layoutProblems, which closes over nothing", () => {
    const inside = /STEPS = \[([^\]]*)\]/.exec(layoutProblems.toString())?.[1] ?? "";
    expect(inside.split(",").map(Number)).toEqual([...TYPE_STEPS]);
  });

  it("says what breaks in a few lines, each box once", () => {
    const p = (check: LayoutProblem["check"], name: string): LayoutProblem => ({ check, box: name, name, element: "", detail: "" });
    expect(layoutSummary([p("headings", "Online · 24 h"), p("headings", "Right now"), p("cut", "Top games"), p("cut", "Top games")])).toEqual([
      "Headings differ in 2 boxes: Online · 24 h and Right now",
      "Text is cut in Top games",
    ]);
    expect(layoutSummary([{ check: "scale", box: "voice", name: "Voice rooms", element: "p", detail: "" }])).toEqual(["Text off the type scale in Voice rooms"]);
    expect(layoutSummary([])).toEqual([]);
  }); // prettier-ignore
});
