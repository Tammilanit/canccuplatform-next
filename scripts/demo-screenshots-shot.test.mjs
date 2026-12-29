// The shots' page rule (#782, docs/design/README.md decision 8): an organiser page whose head has
// no description, or one longer than two sentences, fails its shot.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { descriptionProblem, lastLine, openFront, pageHeadSeen, sequencer, shooter, tabsRowCut } from "./demo-screenshots-shot.mjs";

test("a page with a head and no description fails, naming its path", () => {
  assert.equal(
    descriptionProblem("/admin/people", { head: true, text: "" }),
    "/admin/people has no page description",
  );
});

test("a description of one or two sentences passes, and a page without a head needs none", () => {
  assert.equal(descriptionProblem("/admin/", { head: true, text: "What it is. Why." }), null);
  assert.equal(descriptionProblem("/notify/", { head: false, text: "" }), null);
});

test("three sentences, or more than 240 characters, fail", () => {
  assert.match(descriptionProblem("/x", { head: true, text: "One. Two. Three." }), /longer than two sentences/);
  assert.match(descriptionProblem("/x", { head: true, text: "a".repeat(241) }), /longer than two sentences/);
});

// A minimal DOM for pageHeadSeen, which runs in the page: text nodes and elements with classes.
const txt = (data) => ({ nodeType: 3, data });
const el = (cls, ...childNodes) => ({ nodeType: 1, classList: { contains: (c) => cls.split(" ").includes(c) }, childNodes });
const doc = (head, desc) => ({
  querySelector: (sel) => (sel === "main .lanstage-pagehead" ? head : sel === "main .lanstage-pagehead__desc" ? desc : null),
});

test("the shot reads a description without a status chip's hidden tooltip, as the page checks do", () => {
  const desc = el(
    "lanstage-pagehead__desc",
    txt(" Orders for the evening. "),
    el("lanstage-tip", el("lanstage-chip", txt("Open")), el("lanstage-tip__text", txt("Orders close at 19:55. Late ones wait. Ask the crew."))),
    txt(" Pick up at the bar. "),
  );
  const seen = pageHeadSeen(doc(el("lanstage-pagehead"), desc));
  assert.deepEqual(seen, { head: true, text: "Orders for the evening. Open Pick up at the bar." });
  assert.equal(descriptionProblem("/pizza/", seen), null);
});

// The page_check twins (packages/ui/src/page-check.ts, lanstage_kit/page_check.py) strip tags and
// trim only: the shot counts the markup's indentation as they do, so no description passes the
// shot and fails them.
test("the shot keeps the description's inner whitespace, as the page checks count it", () => {
  const desc = el("lanstage-pagehead__desc", txt(`\n      ${"a".repeat(232)}\n      b.\n    `));
  const seen = pageHeadSeen(doc(el("lanstage-pagehead"), desc));
  assert.equal(seen.text, `${"a".repeat(232)}\n      b.`);
  assert.match(descriptionProblem("/x", seen), /longer than two sentences/);
});

test("the shot sees no head and no description on a page without them", () => {
  assert.deepEqual(pageHeadSeen(doc(null, null)), { head: false, text: "" });
});

// #967: the screen render is shot only at a screen's 16:9, landscape or portrait; the shot is
// refused before a browser window opens.
const refusing = () => {
  const failed = [];
  let opened = 0;
  const deps = {
    browser: {
      newContext: async () => {
        opened += 1;
        throw new Error("no window should open");
      },
    },
    at: (path) => `http://demo.localhost${path}`,
    out: "unused",
    check: true,
    fail: (what) => failed.push(what),
    ok: () => assert.fail("a refused shot is not ok"),
  };
  return { deps, failed, opened: () => opened };
};

test("a shot of the screen render at a size that is not 16:9 fails without opening a window", async () => {
  const { deps, failed, opened } = refusing();
  await shooter(deps)("dev-seed-screen-main", "/screen/zones/main", { width: 1280, height: 800 }, null);
  assert.equal(opened(), 0);
  assert.equal(failed.length, 1);
  assert.match(failed[0], /^dev-seed-screen-main: .*1280×800.*16:9/);
});

test("a storyboard's frames on the screen render at a phone's size fail without opening a window", async () => {
  const { deps, failed, opened } = refusing();
  await sequencer(deps)("stories-x", "/screen/zones/main", { width: 390, height: 844 }, "c=1", async () => {}, []);
  assert.equal(opened(), 0);
  assert.match(failed[0], /^stories-x: .*390×844.*16:9/);
});

// #1642: the weekly rerun (.github/scripts/weekly-rerun.mjs) reads a pass without its last line as
// cut off and shoots it all again, so every exit of a run prints it, the trouble passes' too.
test("a run's last line names its failures, or its views when none failed, with the exit code", () => {
  assert.deepEqual(lastLine({ failures: ["a", "b"], count: 7, out: "shots" }), {
    line: "demo-screenshots: 2 failed",
    code: 1,
  });
  assert.deepEqual(lastLine({ failures: [], count: 7, out: "shots" }), {
    line: "demo-screenshots: 7 views in shots/",
    code: 0,
  });
});

test("demo-screenshots ends every run that shot something through its last line", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./demo-screenshots.mjs", import.meta.url), "utf8");
  // Only the usage error (2) and the dry run (0) exit on their own; neither shoots a view.
  const bare = [...src.matchAll(/process\.exit\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(bare.filter((code) => code !== "2" && code !== "0" && code !== "end.code"), []);
  assert.equal(bare.filter((code) => code === "end.code").length, 2);
});

// A minimal DOM for tabsRowCut (#1671): a row 358 px wide inside 16 px of padding, its children
// boxes that end at `right`, `none` for one that is not shown.
function tabsDoc(rights, { scroll = 358, page = 390, row = true } = {}) {
  const kid = ([text, right]) => ({
    textContent: text,
    shown: right !== null,
    matches: () => true,
    getBoundingClientRect: () => ({ right }),
  });
  const nav = {
    children: rights.map(kid),
    scrollWidth: scroll,
    clientWidth: 358,
    shown: row,
    getBoundingClientRect: () => ({ right: 390 }),
  };
  const view = {
    innerWidth: 390,
    getComputedStyle: (el) => ({ display: el.shown ? "flex" : "none", paddingRight: "16px" }),
  };
  return {
    defaultView: view,
    documentElement: { scrollWidth: page },
    querySelector: (sel) => (sel === ".lanstage-tabs" ? nav : null),
  };
}

test("a phone's tab row that fits, with a tab not shown past its edge, cuts nothing", () => {
  assert.deepEqual(tabsRowCut(tabsDoc([["Orders", 100], ["Record", null], ["2 more", 374]])), []);
  assert.deepEqual(tabsRowCut({ querySelector: () => null }), []);
});

test("a tab past the row's edge, a row that scrolls or a page wider than the window is named", () => {
  assert.deepEqual(tabsRowCut(tabsDoc([["Orders", 100], ["Settings", 380]])), ['"Settings"']);
  assert.deepEqual(tabsRowCut(tabsDoc([["Orders", 100]], { scroll: 420, page: 430 })), [
    "a row that scrolls sideways",
    "a page 430 px wide",
  ]);
});

test("a tab row the page hides cuts nothing (a phone's Scenes editor, scene-390, has none)", () => {
  assert.deepEqual(tabsRowCut(tabsDoc([["Scenes", 100], ["5 more", 380]], { row: false })), []);
});

// #1713: a page whose own stylesheet, script or font answers 404 draws unstyled or half-working,
// and its shot passed. A small page: the document and the files it loads, each with its status,
// as the browser's responses report them.
function smallPage(files, { origin = "http://demo.localhost" } = {}) {
  const failed = [];
  const passed = [];
  const page = {
    handlers: { response: [], requestfailed: [] },
    on(event, fn) {
      this.handlers[event]?.push(fn);
    },
    // A file with status null is dropped by the browser without an answer (net::ERR_ABORTED), as
    // Chromium drops an own stylesheet answered 404 on an error page; `late` ones fail after load.
    async goto(url) {
      const doc = response(url, 200, "document");
      for (const [path, status, type, late] of files) {
        if (late) continue;
        this.emit(path, status, type);
      }
      return doc;
    },
    emit(path, status, type) {
      const at = path.startsWith("http") ? path : `${origin}${path}`;
      if (status === null)
        for (const fn of this.handlers.requestfailed) fn(dropped(at, type));
      else for (const fn of this.handlers.response) fn(response(at, status, type));
    },
    // The page's own wait after load, when a step of the shot may leave the page.
    waitForLoadState: async () => {
      for (const [path, status, type, late] of files) if (late) page.emit(path, status, type);
    },
    evaluate: async () => ({ head: false, text: "" }),
    viewportSize: () => ({ width: 1280, height: 800 }),
    locator: () => ({ first: () => ({ waitFor: async () => {} }) }),
  };
  const context = { newPage: async () => page, addCookies: async () => {}, close: async () => {} };
  const deps = {
    browser: { newContext: async () => context },
    at: (path) => `${origin}${path}`,
    out: "unused",
    check: true,
    fail: (what) => failed.push(what),
    ok: (what) => passed.push(what),
  };
  return { deps, failed, passed, page, context };
}

function dropped(url, type) {
  return { url: () => url, resourceType: () => type, failure: () => ({ errorText: "net::ERR_ABORTED" }) };
}

function response(url, status, type) {
  return {
    url: () => url,
    status: () => status,
    request: () => ({ resourceType: () => type, redirectedFrom: () => null }),
  };
}

test("a shot whose own stylesheet answers 404 fails, naming the file", async () => {
  const { deps, failed, passed } = smallPage([
    ["/notify/static/privacy.css", 404, "stylesheet"],
    ["/admin/static/ui.css", 200, "stylesheet"],
  ]);
  await shooter(deps)("notify-privacy", "/notify/privacy", { width: 1280, height: 800 }, null);
  assert.deepEqual(passed, []);
  assert.equal(failed.length, 1);
  assert.match(failed[0], /^notify-privacy: .*\/notify\/static\/privacy\.css 404/);
});

test("an own script or font that does not answer 200 fails the shot too", async () => {
  for (const [path, status, type] of [
    ["/admin/static/undo.js", 500, "script"],
    ["/admin/static/fonts/inter.woff2", 404, "font"],
  ]) {
    const { deps, failed } = smallPage([[path, status, type]]);
    await shooter(deps)("x", "/admin/", { width: 1280, height: 800 }, null);
    assert.equal(failed.length, 1, path);
    assert.ok(failed[0].includes(`${path} ${status}`), failed[0]);
  }
});

test("own files that answer 200, another address's files and an image's 404 pass", async () => {
  const { deps, failed, passed } = smallPage([
    ["/admin/static/ui.css", 200, "stylesheet"],
    ["/admin/static/ui.js", 200, "script"],
    ["https://cdn.example.org/x.css", 404, "stylesheet"],
    ["/api/screen/files/gone.png", 404, "image"],
  ]);
  await shooter(deps)("x", "/admin/", { width: 1280, height: 800 }, null);
  assert.deepEqual(failed, []);
  assert.equal(passed.length, 1);
});

test("an own stylesheet the browser drops before load fails the shot, named once", async () => {
  const { deps, failed } = smallPage([
    ["/theming/current/admin-tokens.css", 404, "stylesheet"],
    ["/theming/current/admin-tokens.css", null, "stylesheet"],
    ["/bot/static/bot.css", null, "stylesheet"],
  ]);
  await shooter(deps)("discord-no-event", "/bot/", { width: 1280, height: 800 }, null);
  assert.equal(failed.length, 1);
  assert.match(failed[0], /\/theming\/current\/admin-tokens\.css 404, \/bot\/static\/bot\.css net::ERR_ABORTED$/);
});

test("a request cut short after load, as when a shot's step leaves the page, does not fail it", async () => {
  const { deps, failed, passed } = smallPage([["/admin/static/fonts/inter.woff2", null, "font", true]]);
  await shooter(deps)("x", "/admin/", { width: 1280, height: 800 }, null);
  assert.deepEqual(failed, []);
  assert.equal(passed.length, 1);
});

// #1716: the front pass (demo-screenshots-front.mjs) and a storyboard's frames hold their pages to
// the same rule as `shooter`; the bot's no-event 404 was found through the front pass.
test("a front door whose own stylesheet answers 404 fails, naming the file", async () => {
  const { page, context } = smallPage([["/theming/current/admin-tokens.css", 404, "stylesheet"]]);
  page.evaluate = async () => "Sign in";
  await assert.rejects(
    openFront(context, "http://demo.localhost/admin/sign-in", { text: "Sign in" }),
    /\/theming\/current\/admin-tokens\.css 404/,
  );
  const fine = smallPage([["/admin/static/ui.css", 200, "stylesheet"]]);
  fine.page.evaluate = async () => "Sign in";
  assert.equal(await openFront(fine.context, "http://demo.localhost/admin/sign-in", { text: "Sign in" }), fine.page);
});

test("a storyboard whose own script answers 404 fails before it starts, naming the file", async () => {
  const { deps, failed } = smallPage([["/screen/static/player.js", 404, "script"]]);
  let started = false;
  const start = async () => {
    started = true;
  };
  await sequencer(deps)("stories-x", "/screen/zones/main", { width: 1920, height: 1080 }, "c=1", start, []);
  assert.equal(started, false);
  assert.equal(failed.length, 1);
  assert.match(failed[0], /^stories-x: .*\/screen\/static\/player\.js 404/);
  const fine = smallPage([["/screen/static/player.js", 200, "script"]]);
  await sequencer(fine.deps)("stories-x", "/screen/zones/main", { width: 1920, height: 1080 }, "c=1", start, []);
  assert.deepEqual(fine.failed, []);
  assert.equal(started, true);
});
