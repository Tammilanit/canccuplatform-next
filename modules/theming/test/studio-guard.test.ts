/**
 * The layout guard's timing in the Theme studio's screen preview (#1258; studio-guard.js): one
 * check running per drawn version, none left on a screen that never settles, and nothing kept
 * from a page the frame no longer shows. The page script runs as is, with its imports, the clock
 * and the frame stood in for (studio-guard.browser.test.ts runs it in Chromium).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(join(import.meta.dirname, "../static/studio-guard.js"), "utf8").replace(
  /^import .*$/m,
  "",
);

interface Problem {
  check: string;
  box: string;
  element: string;
}
interface Doc {
  fonts: { ready: Promise<void> };
  still: boolean;
  problems: Problem[];
}

function page() {
  let now = 0;
  let seq = 0;
  const intervals = new Map<number, () => void>();
  const notice = { hidden: true, dataset: {} as Record<string, string> };
  const list = {
    items: [] as string[],
    replaceChildren(...li: { textContent: string }[]) {
      this.items = li.map((x) => x.textContent);
    },
  };
  const shown: { dataset: Record<string, string>; contentDocument: Doc | null } = {
    dataset: {},
    contentDocument: null,
  };
  const frame = Object.assign(new EventTarget(), shown);
  const document = {
    querySelector: (sel: string) =>
      sel === "[data-layout-guard]"
        ? notice
        : sel === "[data-layout-guard-list]"
          ? list
          : sel === "iframe[data-screen-preview]"
            ? frame
            : null,
    createElement: () => ({ textContent: "" }),
  };
  const env = {
    document,
    layoutProblems: (doc: Doc) => doc.problems,
    layoutSummary: (ps: Problem[]) => ps.map((p) => `${p.check} in ${p.box}`),
    screenStill: (doc: Doc) => doc.still,
    setInterval: (fn: () => void) => {
      seq += 1;
      intervals.set(seq, fn);
      return seq;
    },
    clearInterval: (id?: number) => {
      if (id !== undefined) intervals.delete(id);
    },
    Date: { now: () => now },
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const script = new Function(...Object.keys(env), SOURCE) as (...args: unknown[]) => void;
  script(...Object.values(env));
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return {
    notice,
    list,
    intervals,
    /** The frame shows a page and the preview tells the guard it drew a version. */
    show(doc: Doc) {
      frame.contentDocument = doc;
    },
    drawn: () => frame.dispatchEvent(new Event("lanstage-screen-drawn")),
    load: () => frame.dispatchEvent(new Event("load")),
    /** Time passes: every running check's turns in it, as the browser runs them. */
    async pass(ms: number) {
      for (let t = 0; t < ms; t += 4000) {
        now += 4000;
        for (const fn of [...intervals.values()]) fn();
      }
      await settle();
    },
    settle,
  };
}

const doc = (problems: Problem[] = [], still = true): Doc => ({
  fonts: { ready: Promise.resolve() },
  still,
  problems,
});
const cut = (box: string): Problem => ({ check: "cut", box, element: "p" });

describe("the layout guard's checks in the screen preview", () => {
  it("runs one check after two versions drawn at once", async () => {
    const p = page();
    p.show(doc([cut("Top games")]));
    p.drawn();
    p.drawn();
    await p.settle();
    expect(p.intervals.size).toBe(1);
    await p.pass(130_000);
    expect(p.intervals.size).toBe(0);
  });

  it("stops looking at a screen that never settles", async () => {
    const p = page();
    p.show(doc([cut("Top games")], false));
    p.drawn();
    await p.settle();
    expect(p.intervals.size).toBe(1);
    await p.pass(130_000);
    expect(p.intervals.size).toBe(0);
    expect(p.notice.dataset.checked).toBeUndefined();
  });

  it("keeps nothing from the last page when the frame loads another zone or the sample screen", async () => {
    const p = page();
    p.show(doc([cut("Top games")]));
    p.drawn();
    await p.settle();
    expect(p.list.items).toEqual(["cut in Top games"]);
    expect(p.notice.hidden).toBe(false);

    // Another zone's page: the last one's problems go, and nothing is looked at until it draws.
    p.show(doc([cut("Voice")]));
    p.load();
    expect(p.list.items).toEqual([]);
    expect(p.notice.hidden).toBe(true);
    await p.pass(8000);
    expect(p.list.items).toEqual([]);
    p.drawn();
    await p.settle();
    expect(p.list.items).toEqual(["cut in Voice"]);
  });
});
