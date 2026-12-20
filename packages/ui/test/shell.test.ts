import { describe, expect, it } from "vitest";
import { errorView } from "../src/error-view.js";
import { html, type Slot } from "../src/html.js";
import {
  barFor,
  dateRange,
  emptyState,
  frontPage,
  initials,
  menuFor,
  notice,
  shellPage,
  timeLabel,
  type EventInfo,
} from "../src/shell.js";

const s = (h: { toString(): string }): string => h.toString();
const EVENT: EventInfo = {
  name: "Demo <Event>",
  status: "live",
  timeZone: "UTC",
  startsAt: "2026-03-14T08:00:00Z",
  endsAt: "2026-03-15T16:00:00Z",
  venue: "Demo Venue",
};
const NOW = new Date("2026-03-14T18:42:00Z");
const ORGANISER = { userName: "Demo Organiser", rights: new Set(["theming.theme.write"]) };

describe("menuFor", () => {
  it("lists only the pages the rights open and drops empty groups", () => {
    const groups = menuFor(new Set(["agenda.crew.read", "admin.settings.read"]));
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      // The settings right opens Games too: its Wiki panel and Hot games settings (#1266).
      ["Run the event", ["home", "agenda", "games"]],
      ["Admin", ["settings", "health"]],
    ]);
  });
  it("opens Games under Run the event with any games right (#1266)", () => {
    for (const right of ["games.catalogue.moderate", "games.ignore.write", "games.notes.write"]) {
      const groups = menuFor(new Set([right]));
      expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
        ["Run the event", ["home", "games"]],
      ]);
      expect(groups[0]?.items[1]).toMatchObject({ href: "/games/crew", icon: "gamepad" });
    }
  });
  // #782: the admin home opens to whoever may open any other page, and leads the menu.
  it("opens Home to whoever may open another page, and to no one else", () => {
    const first = menuFor(new Set(["moments.announce"]))[0]?.items[0];
    expect(first).toMatchObject({ id: "home", label: "Home", href: "/admin/", icon: "home" });
    expect(menuFor(new Set(["screen.content.write"]))).toEqual([]);
    expect(menuFor(new Set())).toEqual([]);
  });
  it("opens Screen studio to a role with content or bundle rights only", () => {
    for (const right of ["screen.content.read", "screen.bundle.write"]) {
      const groups = menuFor(new Set([right]));
      expect(groups.flatMap((g) => g.items.map((i) => i.id))).toEqual(["home", "screen"]);
    }
    // No Studio tab opens with it alone (#611): Schedule and Content need screen.content.read.
    expect(menuFor(new Set(["screen.content.write"]))).toEqual([]);
  });
});

describe("barFor", () => {
  it("puts Quick add in the middle of five slots for an organiser", () => {
    const all = new Set(["agenda.items.write", "notify.topics.write", "screen.devices.read"]);
    expect(barFor(all).map((b) => b.label)).toEqual([
      "Run of show",
      "Notifications",
      "Quick add",
      "Screens",
    ]);
  });
  it("gives fewer slots for fewer rights", () => {
    expect(barFor(new Set(["agenda.crew.read"])).map((b) => b.id)).toEqual(["agenda"]);
  });
});

describe("shellPage", () => {
  const doc = s(
    shellPage({
      title: "Theme",
      description: "d",
      current: "theme",
      event: EVENT,
      session: ORGANISER,
      tabs: [
        { href: "/theming/studio/", label: "Brand kit", current: true },
        { href: "/theming/studio/history", label: "History" },
      ],
      body: html`<p>body</p>`,
      now: NOW,
    }),
  );

  it("links the event's admin tokens after ui.css, and the hub's own tokens on a front page (#432)", () => {
    const tokens = doc.indexOf('href="/theming/current/admin-tokens.css"');
    expect(doc.indexOf("/ui/ui.css")).toBeLessThan(tokens);
    const front = s(frontPage({ title: "Check in", card: "", event: EVENT, surface: "hub" }));
    expect(front).toContain('<link rel="stylesheet" href="/theming/current/tokens.css">');
  });
  it("draws the width: wide stops at 120rem (amendment 3), narrow at 40rem, the default at 64rem", () => {
    const main = (width?: "narrow" | "wide") =>
      /<main class="([^"]*)"/.exec(
        s(
          shellPage({
            title: "T",
            description: "d",
            session: ORGANISER,
            body: "",
            ...(width ? { width } : {}),
          }),
        ),
      )?.[1];
    expect(main("wide")).toBe("lanstage-main lanstage-main--wide");
    expect(main("narrow")).toBe("lanstage-main lanstage-main--narrow");
    expect(main()).toBe("lanstage-main");
  });
  it("is phone-ready and escapes the event's name", () => {
    expect(doc).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(doc).toContain("Demo &lt;Event&gt;");
    expect(doc).not.toContain("Demo <Event>");
  });
  it("marks the current page in the menu and the tabs", () => {
    expect(doc).toMatch(
      /<a class="lanstage-menu__item[^"]*" href="\/theming\/studio\/" aria-current="page">/,
    );
    expect(doc).toMatch(/href="\/theming\/studio\/" aria-current="page">Brand kit/);
    expect(doc).not.toContain("/agenda/");
  });
  it("marks no menu item on an error page, which is nowhere in the menu", () => {
    const error = s(
      shellPage({
        title: "Not found",
        description: "d",
        current: "theme",
        session: ORGANISER,
        body: "",
        plain: true,
      }),
    );
    expect(error).not.toContain("aria-current");
  });
  it("loads the offline fallback for a signed-in shell only", () => {
    expect(doc).toContain('<script src="/admin/static/shell.js" defer></script>');
    expect(s(shellPage({ title: "x", description: "d", body: "" }))).not.toContain("shell.js");
  });
  it("shows who is signed in and signs out by POST", () => {
    expect(doc).toContain("Demo Organiser");
    expect(doc).toContain('<form method="post" action="/admin/sign-out">');
  });
  it("shows the event's dates, state and clock with its zone", () => {
    expect(doc).toContain("Sat 14 – Sun 15 Mar");
    expect(doc).toContain('lanstage-badge lanstage-badge--ok">Live');
    expect(doc).toMatch(/class="lanstage-clock"[^>]*>18:42<small>UTC<\/small>/);
  });
  it("has no clock before the event starts", () => {
    const early = s(
      shellPage({
        title: "x",
        description: "d",
        event: EVENT,
        body: "",
        now: new Date("2026-03-13T12:00:00Z"),
      }),
    );
    expect(early).toContain("Starts Sat");
    expect(early).not.toContain("lanstage-clock");
  });
  it("leaves out of More what the bar shows", () => {
    const writer = {
      userName: "W",
      rights: new Set(["agenda.items.write", "admin.settings.read"]),
    };
    const page = s(
      shellPage({ title: "x", description: "d", event: EVENT, session: writer, body: "" }),
    );
    expect(page).toContain('class="lanstage-menu__item lanstage-menu__item--bar" href="/agenda/"');
    expect(page).toContain('class="lanstage-menu__item" href="/admin/settings"');
    expect(page).toContain("Sat 14 – Sun 15 Mar · Demo Venue");
  });
  it("offers Quick add only with the right to add", () => {
    expect(doc).not.toContain("Quick add");
    const writer = { userName: "W", rights: new Set(["agenda.items.write"]) };
    const other = s(
      shellPage({ title: "x", description: "d", current: "agenda", session: writer, body: "" }),
    );
    expect(other).toContain('href="/agenda/add"');
  });
  it("marks an archived event with a badge and a banner", () => {
    const archived = s(
      shellPage({
        title: "x",
        description: "d",
        event: { ...EVENT, status: "archived" },
        session: ORGANISER,
        body: "",
      }),
    );
    expect(archived).toContain(">Archived<");
    expect(archived).toContain("lanstage-banner");
  });
  it("leaves Quick add out of the bar of an archived event", () => {
    const writer = { userName: "W", rights: new Set(["agenda.items.write"]) };
    const event = { ...EVENT, status: "archived" as const };
    const archived = s(
      shellPage({ title: "x", description: "d", event, session: writer, body: "" }),
    );
    expect(archived).not.toContain('href="/agenda/add"');
    expect(archived).toContain('href="/agenda/"');
  });
  it("shows the event's logo, which is its initials without one (theming's /theming/logo)", () => {
    expect(doc).toContain(
      '<header class="lanstage-header"><img class="lanstage-header__logo" src="/theming/logo" alt="">',
    );
    const bare = s(shellPage({ title: "x", description: "d", body: "" }));
    expect(bare).not.toContain("lanstage-header__logo");
  });
  it("shows three sub-page tabs on a phone and the rest behind a count", () => {
    const tabs = ["Live", "Devices", "Zones", "Schedule", "Content", "Ticker"].map((label) => ({
      href: `/s/${label}`,
      label,
      current: label === "Content",
    }));
    const page = s(
      shellPage({ title: "Studio", description: "d", session: ORGANISER, tabs, body: "" }),
    );
    const nav = /<nav class="lanstage-tabs".*?<\/nav>/.exec(page)?.[0] ?? "";
    // The current tab stays among the three a phone shows.
    for (const shown of ["Live", "Devices", "Content"]) {
      expect(nav).toMatch(new RegExp(`<a href="/s/${shown}"[^>]*>${shown}</a>`));
    }
    for (const extra of ["Zones", "Schedule", "Ticker"]) {
      expect(nav).toContain(`<a class="lanstage-tabs__extra" href="/s/${extra}">${extra}</a>`);
    }
    expect(nav).toContain('popovertarget="lanstage-tabs-more">3 more</button>');
    const more = nav.slice(nav.indexOf('id="lanstage-tabs-more"'));
    expect(more).toContain('<a href="/s/Zones">Zones</a>');
    const two = s(
      shellPage({
        title: "x",
        description: "d",
        session: ORGANISER,
        tabs: tabs.slice(0, 3),
        body: "",
      }),
    );
    expect(two).not.toContain("lanstage-tabs__more");
  });
});

describe("errorView", () => {
  it("never shows the right a page needs", () => {
    const view = s(
      errorView(
        { status: 403, code: "missing_right", message: "needs right theming.theme.write" },
        {
          session: ORGANISER,
          page: "the Theme studio",
          event: "Demo Event",
        },
      ),
    );
    expect(view).toContain("No access");
    expect(view).toContain("doesn&#39;t include the Theme studio");
    expect(view).not.toContain("theming.theme.write");
  });
  it.each([
    [404, "not_found", "Not found"],
    [403, "admin_access_restricted", "Venue network only"],
    [409, "event_archived", "Event archived"],
    [503, "tenants_unavailable", "Something went wrong"],
  ])("%i %s is %s", (status, code, title) => {
    const view = s(errorView({ status, code, message: "raw detail" }, { session: ORGANISER }));
    expect(view).toContain(title);
    expect(view).not.toContain("raw detail");
  });
  it("says off the venue network that the organiser chose it, without Wi-Fi or a VPN (#778)", () => {
    const view = s(errorView({ status: 403, code: "admin_access_restricted", message: "x" }, {}));
    expect(view).toContain(
      "This event&#39;s organiser pages open only from the venue&#39;s network.",
    );
    expect(view).toContain("Ask an organiser if you need in.");
    expect(view).not.toMatch(/VPN|Wi-Fi/);
  });
  it("offers the way back on a not-found page without a session", () => {
    const back = { href: "/theming/studio/", label: "Back to the Theme studio" };
    const view = s(errorView({ status: 404, code: "not_found", message: "x" }, { back }));
    expect(view).toContain('href="/theming/studio/">Back to the Theme studio</a>');
  });
  it("offers the way back, not a retry, after a form post", () => {
    const back = { href: "/theming/studio/", label: "Back to the Theme studio" };
    const failed = { status: 500, code: "internal_error", message: "x" };
    const view = s(errorView(failed, { session: ORGANISER, back }));
    expect(view).not.toContain("Try again</a>");
    expect(view).toContain("Back to the Theme studio</a>");
    const retried = s(
      errorView(failed, { session: ORGANISER, back, retry: "/theming/studio/?a=1" }),
    );
    expect(retried).toContain("Try again</a>");
    expect(retried).not.toContain("Back to the Theme studio</a>");
  });
  it("says a refused change in the module's own words", () => {
    const view = s(
      errorView({ status: 400, code: "invalid_request", message: "Pick a colour." }, {}),
    );
    expect(view).toContain("Couldn&#39;t do that");
    expect(view).toContain("Pick a colour.");
  });
});

describe("parts", () => {
  it("empty state and notice", () => {
    expect(
      s(
        emptyState({
          icon: "calendar",
          title: "Nothing yet",
          text: "Add one.",
          action: html`<a>Add</a>`,
        }),
      ),
    ).toMatchSnapshot();
    expect(s(notice({ kind: "ok", title: "Saved", text: "Applies now." }))).toMatchSnapshot();
  });
  it("front page", () => {
    expect(
      s(frontPage({ title: "Sign in", event: EVENT, card: html`<h1>Sign in</h1>`, now: NOW })),
    ).toContain(
      '<div class="lanstage-poster"><img class="lanstage-poster__logo" src="/theming/logo" alt=""><div class="lanstage-poster__name">Demo &lt;Event&gt;',
    );
  });
  it("front page without an event shows the platform poster, never an empty one (#708)", () => {
    const doc = s(frontPage({ title: "Sign in", card: html`<h1>Sign in</h1>` }));
    expect(doc).not.toContain('<div class="lanstage-poster__name"></div>');
    expect(doc).not.toContain("/theming/logo"); // no event, so theming has no logo to give
    expect(doc).toContain(
      '<div class="lanstage-poster lanstage-poster--platform"><span class="lanstage-poster__mark" aria-hidden="true">L</span><div class="lanstage-poster__name">LANstage</div><p class="lanstage-poster__meta">Organisers and crew sign in here</p></div>',
    );
  });
  it("front page without an event leaves the organisers' line off the hub's pages (#708)", () => {
    const doc = s(frontPage({ title: "Check in", card: "", surface: "hub" }));
    expect(doc).toContain('<div class="lanstage-poster__name">LANstage</div></div>');
    expect(doc).not.toContain("Organisers and crew");
  });
  it("front page with the privacy tag as the page's last child", () => {
    const doc = s(frontPage({ title: "Check in", card: "", privacy: "/notify/privacy" }));
    expect(doc).toContain(
      '<a class="lanstage-privacy-link" href="/notify/privacy">Privacy</a>\n</body>',
    );
    expect(doc).toContain("lanstage-front--privacy");
  });
});

describe("time", () => {
  it("is 24-hour in the event's zone", () => {
    expect(timeLabel("2026-03-14T18:42:00Z", "Europe/Helsinki")).toBe("20:42");
  });
  it("names both days of a range in one month once", () => {
    expect(dateRange(EVENT)).toBe("Sat 14 – Sun 15 Mar");
    expect(dateRange({ ...EVENT, endsAt: "2026-04-02T10:00:00Z" })).toBe("Sat 14 Mar – Thu 2 Apr");
  });
});

describe("initials", () => {
  it("takes the first letter of each of the first two words, upper-cased", () => {
    expect(initials("  demo   event night ")).toBe("DE");
    expect(initials("solo")).toBe("S");
    expect(initials("   ")).toBe("?");
  });

  it("takes whole characters, so an emoji or an astral letter is never cut in half", () => {
    expect(initials("\u{1F389} party")).toBe("\u{1F389}P");
    expect(initials("\u{10428}\u{10429} x")).toBe("\u{10400}X");
  });

  it("leaves escaping to the page, which draws them as text", () => {
    expect(initials("<a> & b")).toBe("<&");
  });
});

describe("the page description (#782)", () => {
  it("draws it under the title", () => {
    const page = s(
      shellPage({ title: "Settings", description: "What this page is for.", body: "" }),
    );
    expect(page).toContain('<p class="lanstage-pagehead__desc">What this page is for.</p>');
  });

  it("refuses an organiser page without one", () => {
    expect(() => shellPage({ title: "Settings", description: "", body: "" })).toThrow(
      "page description required: Settings",
    );
  });

  it('refuses a falsy slot, as from `cond && "…"`, like a missing one', () => {
    const falsy: Slot[] = [false, null, [], [false, " "], html`  `];
    for (const description of falsy) {
      expect(() => shellPage({ title: "Settings", description, body: "" })).toThrow(
        "page description required: Settings",
      );
    }
  });

  it("needs none on a plain error page", () => {
    expect(
      s(shellPage({ title: "Not found", plain: true, description: "", body: "x" })),
    ).not.toContain("lanstage-pagehead__desc");
  });
});

// #782 (Q4): the event's short name in the header on a phone, its poster text on the front door.
describe("the event's short name and poster text", () => {
  const named = { ...EVENT, shortName: "Demo", description: "A weekend of <games>." };
  it("puts the short name in the header for phones and the name for wider screens", () => {
    const doc = s(shellPage({ title: "X", description: "For X.", event: named, body: "" }));
    expect(doc).toContain(
      '<span class="lanstage-header__title"><span class="lanstage-hide-phone">Demo &lt;Event&gt;</span><span class="lanstage-show-phone">Demo</span></span>',
    );
    expect(s(shellPage({ title: "X", description: "For X.", event: EVENT, body: "" }))).toContain(
      '<span class="lanstage-header__title">Demo &lt;Event&gt;</span>',
    );
  });
  it("shows the poster text under the event's name on the front door", () => {
    const front = s(frontPage({ title: "Sign in", event: named, card: "" }));
    expect(front).toContain('<p class="lanstage-poster__about">A weekend of &lt;games&gt;.</p>');
    expect(s(frontPage({ title: "Sign in", event: EVENT, card: "" }))).not.toContain(
      "poster__about",
    );
  });
});
