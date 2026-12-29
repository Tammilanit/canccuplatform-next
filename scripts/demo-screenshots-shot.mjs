// The one capture every page shot of scripts/demo-screenshots.mjs goes through, and the window sizes
// they use. A page that does not answer its own status or whose API reads are refused fails, so a
// screenshot of an error never passes for a real one.
import { DEMO_HOST } from "../modules/screen/test/stack/client.mjs";
import {
  collectSamples,
  judgePage,
} from "../modules/screen/test/stack/readability.mjs";
import { screenSizeProblem } from "../modules/screen/test/stack/screen-size.mjs";

export const DESK = { width: 1280, height: 800 };
export const PHONE = { width: 390, height: 844 };
// The narrowest phone a page's tabs must fit (#1671), beside PHONE.
const NARROW_PHONE = 360;
// Settings' Last changes sit beside the list only from 1440 px (docs/design/mockups.html, sheet 2).
export const WIDE = { width: 1440, height: 900 };

/**
 * A window only the screenshot book takes (#835, docs/ci.md#tiers): a screen at 4K or a screen in
 * portrait. A phone is narrower than any screen.
 */
export const bookOnly = ({ width, height }) =>
  Math.max(width, height) > 1920 || (height > width && width >= 1080);

/** The book's window outside the book: a list demo-screenshots.mjs does not cut (BOOK_ONLY). */
const outsideBook = (name, { width, height }) =>
  `${name}: ${width}×${height} is the screenshot book's; add its list to BOOK_ONLY (demo-screenshots.mjs)`;

export const firstLine = (err) =>
  String(err?.message ?? err)
    .split("\n")[0]
    .slice(0, 300);

// A run's last line and exit code. The weekly rerun (.github/scripts/weekly-rerun.mjs) reads a pass
// without it as cut off and shoots everything again (#1642).
export const lastLine = ({ failures, count, out }) =>
  failures.length
    ? { line: `demo-screenshots: ${failures.length} failed`, code: 1 }
    : { line: `demo-screenshots: ${count} views in ${out}/`, code: 0 };

export const cookieOn = (pair, domain = DEMO_HOST) => {
  const cut = pair.indexOf("=");
  return {
    name: pair.slice(0, cut),
    value: pair.slice(cut + 1),
    domain,
    path: "/",
  };
};

// What a page loads from the platform's own address and needs to draw as it should (#1713).
const OWN_FILES = new Set(["stylesheet", "script", "font"]);

/**
 * Notes each stylesheet, script and font from the page's own address (`url`'s origin) that does
 * not answer 200, as "<path> <status>": a page without its CSS or JS still answers 200 and is shot
 * unstyled or half-working. A redirect is followed, so its 3xx is not counted; files from another
 * address are not the platform's to answer. Chromium drops some of them without an answer (an
 * own stylesheet answered 404 on an error page), so a request that fails counts too, as
 * "<path> <error>", but only until `loaded()`: after load a step of the shot may leave the page,
 * which cuts its requests short. Call `loaded()` once `goto` has returned.
 */
export function watchOwnFiles(page, url) {
  const { origin } = new URL(url);
  const missing = new Map();
  let loading = true;
  const own = (at, type) => at.origin === origin && OWN_FILES.has(type);
  page.on("response", (r) => {
    const at = new URL(r.url());
    const status = r.status();
    if (!own(at, r.request().resourceType())) return;
    if (status !== 200 && (status < 300 || status >= 400) && !missing.has(at.pathname))
      missing.set(at.pathname, status);
  });
  page.on("requestfailed", (r) => {
    const at = new URL(r.url());
    if (loading && own(at, r.resourceType()) && !missing.has(at.pathname))
      missing.set(at.pathname, r.failure()?.errorText ?? "failed");
  });
  return {
    missing,
    loaded: () => {
      loading = false;
    },
  };
}

/** Throws, naming the files, when `watchOwnFiles` noted any. */
export function ownFilesAnswered({ missing }) {
  if (missing.size)
    throw new Error(
      `its own files answered ${[...missing].map(([path, why]) => `${path} ${why}`).join(", ")}`,
    );
}

/**
 * The page rule of the organiser pages (#782, docs/design/README.md decision 8): a page with a
 * title row says what it is for in one or two sentences, at most 240 characters. `seen` is what
 * the page shows: whether it has a title row and its description's text. Null when it passes.
 */
export function descriptionProblem(path, seen) {
  if (!seen.head) return null;
  if (seen.text === "") return `${path} has no page description`;
  const ends = seen.text.match(/[.!?](?=\s|$)/g) ?? [];
  if (seen.text.length > 240 || ends.length > 2)
    return `${path} has a page description longer than two sentences`;
  return null;
}

/**
 * What the page rule reads on a page: whether it has a title row and its description's text,
 * without a status chip's tooltip, which is shown on demand (as both page_check twins read it).
 * Runs in the page through `page.evaluate`, so it keeps its helper inside.
 */
export function pageHeadSeen(doc = document) {
  const textOf = (node) =>
    node.nodeType === 3
      ? node.data
      : node.classList?.contains("lanstage-tip__text")
        ? ""
        : [...node.childNodes].map(textOf).join("");
  const desc = doc.querySelector("main .lanstage-pagehead__desc");
  return {
    head: doc.querySelector("main .lanstage-pagehead") !== null,
    // Trimmed only, whitespace inside kept: the twins count it, so all three read one length.
    text: desc ? textOf(desc).trim() : "",
  };
}

/**
 * `shot(name, path, viewport, cookie, options)`: one page in a fresh context, written to
 * `out/<name>.png` unless `check`. A failure is handed to `fail`, never thrown, so the run goes on.
 * `host` opens it on another hostname than the demo event's (the superadmin's, #1302).
 * `after(page)` puts back what `ready` changed for the view (a module switched off, #745), once
 * the shot is taken or failed, so the shots after it see the event as it was.
 * Without `book`, a window only the book takes fails.
 */
export function shooter({ browser, at, out, check, book = false, fail, ok }) {
  return async function shot(
    name,
    path,
    viewport,
    cookie,
    {
      fullPage = true,
      ready,
      readable = false,
      status = 200,
      tall = false,
      touch = false,
      inTier = false,
      host,
      after,
      judge,
    } = {},
  ) {
    if (!book && !inTier && bookOnly(viewport)) return fail(outsideBook(name, viewport));
    const refused = screenSizeProblem(path, viewport);
    if (refused) return fail(`${name}: ${refused}`);
    const url = host ? at(path).replace(`//${DEMO_HOST}`, `//${host}`) : at(path);
    // A touch screen has no hover, so a phone page's `(hover: none)` rules apply.
    const finger = touch ? { hasTouch: true, isMobile: true } : {};
    const context = await browser.newContext({ viewport, ...finger });
    let page;
    try {
      // "a=1; b=2": each pair its own cookie (the session and the language, #1601).
      if (cookie !== null) await context.addCookies(cookie.split("; ").map((c) => cookieOn(c, host)));
      page = await context.newPage();
      // A page whose data read is refused still answers 200 and draws an error view. A 404 is how
      // some reads say "nothing yet", so it passes.
      const refused = [];
      page.on("response", (r) => {
        const { pathname } = new URL(r.url());
        if (
          pathname.startsWith("/api/") &&
          (r.status() === 401 || r.status() === 403 || r.status() >= 500)
        ) {
          refused.push(`${pathname} ${r.status()}`);
        }
      });
      const files = watchOwnFiles(page, url);
      const res = await page.goto(url);
      files.loaded();
      if (res?.status() !== status)
        throw new Error(`answered HTTP ${res?.status()}, not ${status}`);
      // Signed out, a page sends the browser to the sign-in page, which answers 200.
      if (res.request().redirectedFrom())
        throw new Error(`was sent on to ${new URL(res.url()).pathname}`);
      // Pages read their data after load; one that keeps a stream open is shot after the wait.
      if (ready) await ready(page);
      else
        await page
          .waitForLoadState("networkidle", { timeout: 5000 })
          .catch(() => undefined);
      if (refused.length)
        throw new Error(`its API reads answered ${refused.join(", ")}`);
      ownFilesAnswered(files);
      const described = descriptionProblem(path, await page.evaluate(pageHeadSeen));
      if (described) throw new Error(described);
      if (tall) {
        // A full-page capture would leave the sticky bottom bar where the window ended.
        const { width, height } = page.viewportSize();
        const full = await page.evaluate(
          () => document.documentElement.scrollHeight,
        );
        if (full > height) await page.setViewportSize({ width, height: full });
        await page.waitForTimeout(500);
      } else if (fullPage && viewport.width === PHONE.width) {
        // A phone page is shot as tall as it is, so what sticks to the bottom (the bar, an action
        // row) sits where it does once the page is scrolled to its end, not over its middle.
        const height = await page.evaluate(
          () => document.documentElement.scrollHeight,
        );
        if (height > viewport.height)
          await page.setViewportSize({ ...viewport, height });
      }
      if (!check)
        await page.screenshot({
          path: `${out}/${name}.png`,
          fullPage: fullPage && !tall,
        });
      if (readable) await judged(page);
      // A list's own check of the drawn page (the organiser looks' contrast, #1600).
      if (judge) await judge(page);
      if (viewport.width === PHONE.width) {
        const cut = await phoneTabsProblem(page);
        if (cut) throw new Error(cut);
      }
      ok(`${name}.png  ${url}`);
    } catch (err) {
      fail(`${name}: ${url}: ${firstLine(err)}`);
    } finally {
      if (after && page)
        await after(page).catch((err) => fail(`${name}: putting it back: ${firstLine(err)}`));
      await context.close();
    }
  };
}

/**
 * The front pass's page (demo-screenshots-front.mjs), opened in `context` at `url` and checked as
 * `o` lists: its status (200 unless `o.status`), `o.act` done, its own files answered (#1713) and
 * every `o.text` said. Here, not in that script, which launches a browser as it loads (#1716).
 */
export async function openFront(context, url, o) {
  const page = await context.newPage();
  const files = watchOwnFiles(page, url);
  const res = await page.goto(url);
  files.loaded();
  if (res?.status() !== (o.status ?? 200))
    throw new Error(`answered HTTP ${res?.status()}`);
  if (o.act) await o.act(page, context);
  // Back restores the scroll an act left; a full-page shot then draws the sticky menu that far
  // down (O1 of the step 6 book). The shot starts at the page's top, as it opens.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page
    .waitForLoadState("networkidle", { timeout: 5000 })
    .catch(() => undefined);
  ownFilesAnswered(files);
  const shown = await page.evaluate(() => document.body.innerText);
  for (const t of [o.text].flat())
    if (!shown.includes(t)) throw new Error(`does not say "${t}"`);
  return page;
}

/**
 * A screen's text against the screens' readability rules (modules/screen/test/stack/readability.mjs:
 * size, contrast, clipping), as the screens' own shots are judged; a storyboard's steps and stings
 * too (#625), which drew small and dark on dark before the check saw them.
 */
async function judged(page) {
  const problems = judgePage(await page.evaluate(collectSamples));
  if (problems.length > 0)
    throw new Error(
      `${problems.length} readability problems: ${problems.slice(0, 4).join("; ")}`,
    );
}

/**
 * `sequence(name, path, viewport, cookie, start, frames)`: one page, kept open while a storyboard
 * plays on it, `start(page)` once it has drawn, then each frame `[suffix, ready]` written to
 * `out/<name>-<suffix>.png` once `ready(page)` answers, and judged for readability. A failure is
 * handed to `fail`; the frames after it are not taken. Without `book`, as `shooter`.
 */
export function sequencer({ browser, at, out, check, book = false, fail, ok }) {
  return async function sequence(name, path, viewport, cookie, start, frames) {
    if (!book && bookOnly(viewport)) return fail(outsideBook(name, viewport));
    const refused = screenSizeProblem(path, viewport);
    if (refused) return fail(`${name}: ${refused}`);
    const url = at(path);
    const context = await browser.newContext({ viewport });
    try {
      await context.addCookies([cookieOn(cookie)]);
      const page = await context.newPage();
      const files = watchOwnFiles(page, url);
      const res = await page.goto(url);
      files.loaded();
      if (res?.status() !== 200)
        throw new Error(`answered HTTP ${res?.status()}, not 200`);
      await page.locator(".lanstage-layout").first().waitFor({ timeout: 30_000 });
      ownFilesAnswered(files);
      await start(page);
      for (const [suffix, ready] of frames) {
        await ready(page);
        if (!check)
          await page.screenshot({ path: `${out}/${name}-${suffix}.png` });
        try {
          await judged(page);
        } catch (err) {
          throw new Error(`${suffix}: ${firstLine(err)}`);
        }
        ok(`${name}-${suffix}.png  ${url}`);
      }
    } catch (err) {
      fail(`${name}: ${url}: ${firstLine(err)}`);
    } finally {
      await context.close();
    }
  };
}

// The visitor's language choice under More, and the check that Finnish (often a third longer)
// cuts no word. Here, not in demo-screenshots-languages.mjs, so a page list can use them without
// that module's imports, which scripts/a11y-check would have to copy (#1655).
export const FI = "lanstage_lang=fi";

/** What cuts a word on the page: the page wider than the window, or a box clipping its text. */
export function cutWords(page) {
  return page.evaluate(() => {
    const out = [];
    const wide = document.documentElement.scrollWidth;
    if (wide > window.innerWidth + 1) out.push(`the page is ${wide} px wide`);
    for (const el of document.body.querySelectorAll("*")) {
      const own = [...el.childNodes].some(
        (n) => n.nodeType === 3 && n.textContent.trim(),
      );
      if (!own) continue;
      const s = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      // Hidden, or the visually-hidden pattern a screen reader reads (1 px, clipped on purpose).
      if (s.display === "none" || s.visibility === "hidden" || box.width <= 2)
        continue;
      const clips = s.overflowX !== "visible" || s.textOverflow === "ellipsis";
      if (clips && el.scrollWidth > el.clientWidth + 1)
        out.push(
          `"${el.textContent.trim().slice(0, 40)}" in <${el.tagName.toLowerCase()}>`,
        );
    }
    return out;
  });
}

/** What cuts a phone's tab row (#1671), run in the page: a tab past the row's edge (it scrolls
 * sideways or is cut), a row that scrolls, or a page wider than the window. */
export function tabsRowCut(doc = document) {
  const nav = doc.querySelector(".lanstage-tabs");
  if (!nav) return [];
  const view = doc.defaultView;
  const shown = (el) => view.getComputedStyle(el).display !== "none";
  // A row the page hides (a phone's editor page of its own) has no edge: its tabs are not cut.
  if (!shown(nav)) return [];
  const edge =
    nav.getBoundingClientRect().right -
    parseFloat(view.getComputedStyle(nav).paddingRight);
  const out = [...nav.children]
    .filter(
      (el) =>
        el.matches("a, .lanstage-tabs__more") &&
        shown(el) &&
        el.getBoundingClientRect().right > edge + 0.5,
    )
    .map((el) => `"${el.textContent.trim()}"`);
  if (nav.scrollWidth > nav.clientWidth + 1) out.push("a row that scrolls sideways");
  const wide = doc.documentElement.scrollWidth;
  if (wide > view.innerWidth + 1) out.push(`a page ${wide} px wide`);
  return out;
}

/** A phone page's tabs at 390 px, then at 360 (shell.js fits them again on the resize). */
async function phoneTabsProblem(page) {
  if ((await page.locator(".lanstage-tabs").count()) === 0) return null;
  const size = page.viewportSize();
  for (const width of [PHONE.width, NARROW_PHONE]) {
    if (width !== size.width) {
      await page.setViewportSize({ ...size, width });
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => setTimeout(done))),
      );
    }
    const cut = await page.evaluate(tabsRowCut);
    if (cut.length) return `at ${width} px the tabs cut ${cut.join(", ")}`;
  }
  return null;
}
