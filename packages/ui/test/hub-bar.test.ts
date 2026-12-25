/**
 * The hub's one menu (#1555): which entries a page draws, in which order and where, from
 * src/hub-bar.json alone. hub-bar-cases.json holds the markup of each case; kit-py's
 * tests/test_ui_hub.py draws the same cases and must match it, so the two languages draw one bar.
 * `UPDATE_HUB_BAR_CASES=1 npx vitest run test/hub-bar.test.ts` rewrites the file from this side.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  HUB_BAR,
  UI_TEXTS,
  hubBar,
  uiText,
  type HubBarOptions,
  type HubBarSpec,
} from "../src/hub-bar.js";

const CREW = new Set(["agenda.crew.read"]);
const ORGANISER = new Set(["admin.settings.read", "agenda.items.write"]);
const base: HubBarOptions = {
  event: { name: "Demo Event" },
  current: "now",
  flags: {},
  session: null,
  signIn: "/admin/sign-in?next=%2F",
};
const draw = (o: Partial<HubBarOptions> = {}, spec?: HubBarSpec): string =>
  String(hubBar({ ...base, ...o }, spec));

/** The spec with `ids` served, as the package that builds their pages will set them. */
function serving(...ids: string[]): HubBarSpec {
  const flip = <T extends { id: string }>(e: T): T => (ids.includes(e.id) ? { ...e, served: true } : e); // prettier-ignore
  return { ...HUB_BAR, tabs: HUB_BAR.tabs.map(flip), bell: flip(HUB_BAR.bell) };
}

/** The ids of the tabs, then of the sheet, in their order. */
function ids(doc: string): { tabs: string[]; sheet: string[] } {
  const nav = /<nav class="lanstage-hubbar"[\s\S]*?<\/nav>/.exec(doc)?.[0] ?? "";
  const sheet = /<div class="lanstage-hubmore"[\s\S]*?<\/div>/.exec(doc)?.[0] ?? "";
  const of = (part: string) => [...part.matchAll(/data-hub="([a-z_]+)"/g)].map((m) => m[1] ?? "");
  return { tabs: of(nav), sheet: of(sheet) };
}

describe("the hub's menu", () => {
  it("draws its six tabs, with Food and Play in More's sheet on a phone", () => {
    const doc = draw();
    expect(ids(doc)).toEqual({
      tabs: ["now", "schedule", "games", "food", "play", "more"],
      sheet: ["food", "play", "app", "language", "privacy", "sign_in"],
    });
    // A phone hides the wide tabs, a PC the sheet's copies (ui.css).
    expect(doc).toMatch(
      /class="lanstage-hubbar__item lanstage-hubbar__item--wide"[^>]*data-hub="food"/,
    );
    expect(doc).toMatch(
      /class="lanstage-hubmore__item lanstage-hubmore__item--phone"[^>]*data-hub="play"/,
    );
    expect(doc).toContain('<a class="lanstage-hubhead__event" href="/">');
    expect(doc).toContain(">Demo Event</span>");
  });

  it("offers the app under More while Notifications runs, which serves its page (#1559)", () => {
    expect(draw()).toMatch(
      /<a class="lanstage-hubmore__item" href="\/notify\/app" data-hub="app">.*?<span>Add a shortcut<\/span><\/a>/,
    );
    expect(ids(draw({ flags: { "notify.enabled": false } })).sheet).not.toContain("app");
  });

  it("marks the page you are on, and More when the page sits in its sheet on a phone", () => {
    expect(draw({ current: "games" })).toMatch(/aria-current="page" data-hub="games"/);
    const food = draw({ current: "food" });
    expect(food.match(/aria-current="page" data-hub="food"/g)).toHaveLength(2);
    expect(food).toMatch(/lanstage-hubbar__item--here"[^>]*data-hub="more"/);
    expect(draw({ current: "games" })).not.toContain("lanstage-hubbar__item--here");
  });

  it("works without script: More is a popover button and Sign out a form", () => {
    const doc = draw({ session: { rights: new Set() } });
    expect(doc).toContain('popovertarget="lanstage-hubmore"');
    expect(doc).toContain('id="lanstage-hubmore" popover');
    expect(doc).toContain('<form method="post" action="/admin/sign-out">');
    // The bell's count alone needs one: it is per browser.
    const count = '<script src="/notify/static/bell.js" defer></script>';
    expect(doc.replace(count, "")).not.toContain("<script");
  });

  it("leaves out each module that is off, Schedule's and the bell's too once served", () => {
    const spec = serving("schedule", "news");
    for (const [module, id] of [
      ["games", "games"],
      ["pizza", "food"],
      ["tournament", "play"],
      ["agenda", "schedule"],
      ["notify", "news"],
    ] as const) {
      const on = draw({ session: { rights: new Set() } }, spec);
      const off = draw({ session: { rights: new Set() }, flags: { [`${module}.enabled`]: false } }, spec); // prettier-ignore
      expect(on, module).toContain(`data-hub="${id}"`);
      expect(off, module).not.toContain(`data-hub="${id}"`);
    }
  });

  it("draws Schedule, served since #1556, and the bell, served since #1558", () => {
    const doc = draw({ session: { rights: CREW }, unread: 2 });
    expect(doc).toContain('href="/notify/schedule" data-hub="schedule"');
    expect(doc).toContain('<a class="lanstage-hubbell" href="/notify/news"');
  });

  it("puts Schedule second and the bell in the header once served, its count only signed in", () => {
    const spec = serving("schedule", "news");
    expect(ids(draw({}, spec)).tabs).toEqual(["now", "schedule", "games", "food", "play", "more"]);
    const member = draw({ session: { rights: new Set() }, unread: 2 }, spec);
    expect(member).toContain('<a class="lanstage-hubbell" href="/notify/news" aria-label="News, 2 unread" data-hub="news">'); // prettier-ignore
    expect(member).toContain('<span class="lanstage-hubbell__count" aria-hidden="true">2</span>');
    const guest = draw({ unread: 2 }, spec);
    expect(guest).toContain('aria-label="News" data-hub="news"');
    expect(guest).not.toContain("lanstage-hubbell__count");
    expect(draw({ session: { rights: new Set() }, unread: 0 }, spec)).not.toContain("__count");
  });

  it("loads the bell's count with the bell on every page, not where the bell is off or the preview asks none", () => {
    // prettier-ignore
    const spec = serving("news");
    const bell = '<span class="lanstage-i lanstage-i--bell" aria-hidden="true"></span>';
    const script = '<script src="/notify/static/bell.js" defer></script>';
    for (const current of ["now", "games", "food", "play"]) {
      expect(draw({ current }, spec)).toContain(`data-hub="news">${bell}</a>${script}`);
    }
    expect(draw({ flags: { "notify.enabled": false } }, spec)).not.toContain("bell.js");
    expect(draw({ bellCount: false }, spec)).not.toContain("bell.js");
  });

  it("shows Organiser tools to a crew member, at their first organiser page, not to others", () => {
    expect(draw({ session: { rights: CREW } })).toContain(
      '<a class="lanstage-hubmore__item" href="/admin/desk" data-hub="organiser">',
    );
    expect(draw({ session: { rights: ORGANISER } })).toContain('href="/admin/" data-hub="organiser"'); // prettier-ignore
    expect(draw()).not.toContain('data-hub="organiser"');
    expect(draw({ session: { rights: new Set() } })).not.toContain('data-hub="organiser"');
  });

  it("speaks the event's language and escapes the event's name", () => {
    const fi = draw({ lang: "fi", session: { rights: new Set() } });
    expect(fi).toContain("<span>Nyt</span>");
    expect(fi).toContain("<span>Kirjaudu ulos</span></button>");
    expect(draw({ lang: "sv" })).toContain("<span>Now</span>");
    expect(draw({ event: { name: "<b>&" } })).toContain(">&lt;b&gt;&amp;</span>");
    expect(draw({ event: undefined })).toContain(">Event</span>");
  });

  it("draws the live logo, another one given, or none for null", () => {
    expect(draw()).toContain('<img class="lanstage-hubhead__logo" src="/theming/logo" alt="">');
    const draft = draw({ logoUrl: "/theming/draft/a.svg" });
    expect(draft).toContain(
      '<img class="lanstage-hubhead__logo" src="/theming/draft/a.svg" alt="">',
    );
    expect(draft).not.toContain("/theming/logo");
    const none = draw({ logoUrl: null });
    expect(none).not.toContain("lanstage-hubhead__logo");
    expect(none).toContain(
      '<a class="lanstage-hubhead__event" href="/"><span class="lanstage-hubhead__name">',
    );
  });
});

interface Case {
  name: string;
  options: {
    event: string | null;
    current: string;
    flags: Record<string, boolean>;
    rights: string[] | null;
    signIn: string;
    unread?: number;
    lang?: string;
    served?: string[];
  };
  html?: string;
}

const CASES_FILE = new URL("./hub-bar-cases.json", import.meta.url);
const CASES = JSON.parse(readFileSync(CASES_FILE, "utf8")) as Case[];

const render = (c: Case): string =>
  draw(
    {
      event: c.options.event === null ? undefined : { name: c.options.event },
      current: c.options.current,
      flags: c.options.flags,
      session: c.options.rights === null ? null : { rights: new Set(c.options.rights) },
      signIn: c.options.signIn,
      ...(c.options.unread === undefined ? {} : { unread: c.options.unread }),
      ...(c.options.lang === undefined ? {} : { lang: c.options.lang }),
    },
    serving(...(c.options.served ?? [])),
  );

describe("the cases kit-py draws too", () => {
  it("draws each case's markup", () => {
    if (process.env.UPDATE_HUB_BAR_CASES === "1") {
      const out = CASES.map((c) => ({ ...c, html: render(c) }));
      writeFileSync(CASES_FILE, `${JSON.stringify(out, null, 2)}\n`);
    }
    for (const c of CASES) expect(render(c), c.name).toBe(c.html);
  });
});

describe("packages/ui's texts (#1601)", () => {
  it("has every English text in Finnish, with the same placeholders (the coverage check)", () => {
    const holes = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const en = UI_TEXTS.en ?? {};
    const fi = UI_TEXTS.fi ?? {};
    expect(Object.keys(fi).sort()).toEqual(Object.keys(en).sort());
    for (const [key, text] of Object.entries(en))
      expect(holes(fi[key] ?? ""), key).toEqual(holes(text));
  });

  it("reads a missing Finnish text in English, never as its key", () => {
    expect(uiText("fi", "hub.now")).toBe("Nyt");
    expect(uiText("sv", "hub.now")).toBe("Now");
  });
});
