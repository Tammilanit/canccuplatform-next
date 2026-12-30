/**
 * The Studio's schedule page (#190, plan S2–S3, S10–S11; mockup 09): its right and tab, the
 * calendar drawn from the calendar answer on the hours that matter, a crew item's title only for
 * crew readers, one zone first and the zone picker, the phone's day switch and the places under
 * the page's nonce. The harness's event has no dates, so the page shows the week from today
 * (2026-01-01, a Thursday, 12:00 UTC).
 */
import { withTenant } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyAgendaEvent } from "../src/content/agenda.js";
import { DATABASE_URL, SESSIONS, call, harness, pairDevice } from "./helpers.js";
import type { Harness } from "./helpers.js";

describe.skipIf(!DATABASE_URL)("studio schedule page", () => {
  let h: Harness;
  let device = "";
  const assign = async (zone: string) => {
    const res = await call(h, "PUT", `/api/screen/devices/${device}/assignment`, {
      host: "alpha.test",
      session: "admin",
      body: { zone_key: zone },
    });
    expect(res.statusCode).toBe(200);
  };
  beforeAll(async () => {
    SESSIONS.crewlead = ["screen.content.read", "agenda.crew.read"];
    h = await harness();
    const admin = (method: "POST" | "GET", url: string, body?: unknown) =>
      call(h, method, url, { host: "alpha.test", session: "admin", body });
    await admin("GET", "/api/screen/zones");
    await admin("POST", "/api/screen/zones", { key: "cafe", name: "Café" });
    const make = async (name: string, extra: Record<string, unknown> = {}) =>
      (
        await admin("POST", "/api/screen/playlists", { name, type: "regular", items: [], ...extra })
      ).json<{ id: string }>().id;
    const loop = await make("Welcome loop");
    const menu = await make("Menu");
    await make("Partners", {
      type: "break",
      break: { period_seconds: 3600, break_seconds: 45, window_start_minute: 720, window_end_minute: 1320 },
    }); // prettier-ignore
    const window = (body: Record<string, unknown>) => admin("POST", "/api/screen/schedules", body);
    await window({ zone_key: "main", playlist_id: loop, priority: 10, days: [4], start_minute: 540, end_minute: 1020 }); // prettier-ignore
    await withTenant("alpha", () =>
      applyAgendaEvent(h.db, {
        id: "e_brief",
        type: "agenda.item.added",
        version: 1,
        time: "",
        source: "agenda",
        tenant: "alpha",
        data: {
          item: {
            id: "it_brief",
            title: "Crew briefing",
            visibility: "crew",
            starts_at: "2026-01-01T13:00:00Z",
            ends_at: "2026-01-01T14:00:00Z",
            status: "scheduled",
            revision: 1,
          },
          agenda_version: 1,
        },
      }),
    );
    await window({ zone_key: "main", playlist_id: menu, priority: 50, agenda_item_id: "it_brief" });
    // A screen in the main zone: the page opens on it, though Café comes first in the zone list.
    device = (await pairDevice(h)).id;
    await assign("main");
  });
  afterAll(async () => {
    Reflect.deleteProperty(SESSIONS, "crewlead");
    await h.close();
  });

  const page = (url: string, session?: string) =>
    call(h, "GET", url, { host: "alpha.test", ...(session ? { session } : {}) });

  it("needs screen.content.read: signed out goes to sign in, without the right it is refused", async () => {
    const out = await page("/admin/screen/schedule");
    expect(out.statusCode).toBe(303);
    expect(out.headers.location).toBe("/admin/sign-in?next=%2Fadmin%2Fscreen%2Fschedule");
    const refused = await page("/admin/screen/schedule", "crew");
    expect(refused.statusCode).toBe(403);
    expect(refused.body).not.toContain("screen.content.read");
    expect((await page("/admin/screen/schedule", "ticker")).statusCode).toBe(403);
  });

  it("shows the Schedule tab only to holders of screen.content.read, and opens on it for them", async () => {
    const tabs = (body: string) =>
      [...body.matchAll(/<nav class="lanstage-tabs"[^>]*>(.*?)<\/nav>/g)][0]?.[1] ?? "";
    expect(tabs((await page("/admin/screen/live", "admin")).body)).toContain(">Schedule<");
    expect(tabs((await page("/admin/screen/live", "crew")).body)).not.toContain(">Schedule<");
    expect((await page("/admin/screen/", "content")).headers.location).toBe(
      "/admin/screen/schedule",
    );
  });

  // Whitespace between tags and text is the templates' formatting, not the page's.
  const tight = (body: string) => body.replace(/>\s+/g, ">").replace(/\s+</g, "<");
  const count = (body: string, needle: string) => body.split(needle).length - 1;
  const grid = (body: string) => body.slice(body.indexOf("lanstage-sched__main"), body.indexOf("lanstage-sched__side")); // prettier-ignore

  it("draws one zone's day of seven: the pickers in one row, the blocks, the key and now", async () => {
    const res = await page("/admin/screen/schedule", "content");
    expect(res.statusCode).toBe(200);
    const body = tight(res.body);
    // One zone over seven days does not fit side by side: today shows, the others are picked.
    const days = /<nav class="lanstage-chips lanstage-sched__pick" aria-label="Day">(.*?)<\/nav>/.exec(body)?.[1] ?? ""; // prettier-ignore
    expect(days.match(/<a class="lanstage-chip"/g)).toHaveLength(7);
    expect(days).toContain(
      '<a class="lanstage-chip" href="/admin/screen/schedule?zone=main&amp;day=2026-01-01" aria-current="page">Thu 1 Jan</a>',
    );
    expect(days).toContain(
      'href="/admin/screen/schedule?zone=main&amp;day=2026-01-07">Wed 7 Jan</a>',
    );
    expect(body.match(/<section class="lanstage-sched__day[^"]*" data-date="([^"]+)"/g)).toEqual([
      '<section class="lanstage-sched__day" data-date="2026-01-01"',
    ]);
    // The zone picker, the day picker and Add window share the bar.
    const bar = /<div class="lanstage-sched__bar">(.*?)<\/div><div class="lanstage-sched__layout">/.exec(body)?.[1] ?? ""; // prettier-ignore
    expect(bar).toMatch(/aria-label="Zone">.*aria-current="page">Main[^<]*<\/a>/);
    expect(bar).toContain(
      'href="/admin/screen/schedule?zone=all&amp;day=2026-01-01">All zones</a>',
    );
    expect(bar).toContain('aria-label="Day"');
    // A writer's Add window sits in the same row.
    const writer = tight((await page("/admin/screen/schedule", "editor")).body);
    expect(/<div class="lanstage-sched__bar">(.*?)<\/div><div class="lanstage-sched__layout">/s.exec(writer)?.[1]).toMatch(/aria-label="Day">.*<span class="lanstage-sched__add"><button[^>]*>.*Add window/s); // prettier-ignore
    // One zone and one day need no head: the pickers say which.
    expect(body).toContain("lanstage-sched__grid lanstage-sched__grid--bare");
    expect(body).not.toContain("lanstage-sched__lane-names");
    // Welcome loop waits for Menu 13:00–14:00: filled, then dashed saying for what, then filled.
    expect(body).toMatch(
      /class="lanstage-sched__piece lanstage-sched__piece--plays"><span class="lanstage-sched__line">Welcome loop<\/span><span class="lanstage-sched__line lanstage-sched__more">09:00–17:00<\/span><\/span><span id="lanstage-sched-\d+" class="lanstage-sched__piece lanstage-sched__piece--waits"><span class="lanstage-sched__line">Waits for Menu<\/span><\/span><span id="lanstage-sched-\d+" class="lanstage-sched__piece lanstage-sched__piece--plays"><\/span>/,
    );
    // A name under 8 characters is drawn whole wherever it fits (the fit browser test measures it).
    expect(body).toMatch(/<span class="lanstage-sched__line lanstage-sched__line--short"\s*><span class="lanstage-sched__name">Menu<\/span><\/span\s*><span class="lanstage-sched__line lanstage-sched__more">13:00–14:00<\/span>/); // prettier-ignore
    expect(body).toMatch(/popovertarget="lanstage-sched-\d+-about"/);
    expect(body).toMatch(
      /<div id="lanstage-sched-\d+-about" class="lanstage-sched__about" popover>/,
    );
    expect(body).toContain("<li>13:00–14:00: waits for Menu (lower priority)</li>");
    // The key above the grid, as drawn.
    expect(body).toContain("Plays");
    expect(body).toContain("Waits for another");
    expect(body).toContain("Breaks may come");
    // The hours that matter: an hour before the first window (09:00) to the breaks' end (22:00);
    // the now badge (12:00) hides the label it would lie on.
    expect(body).toContain('<div aria-hidden="true"><span>08:00</span>');
    expect(body).toContain('<span class="lanstage-sched__hour--covered">12:00</span>');
    expect(body).toContain("<span>21:00</span></div>");
    expect(body).not.toContain("<span>22:00</span>");
    expect(count(body, 'class="lanstage-sched__now"')).toBe(1);
    expect(body).toMatch(/<span id="lanstage-sched-\d+" class="lanstage-sched__now-badge">12:00<\/span>/); // prettier-ignore
    // The side panel: Now for every zone, Breaks, Worth a look, and "what plays at…" closed.
    const side = /<aside class="lanstage-sched__side">(.*?)<\/aside>/.exec(body)?.[1] ?? "";
    const order = ["Now", "Breaks", "Worth a look", "What plays at…"].map((h) => side.indexOf(`>${h}</h2>`)); // prettier-ignore
    expect(order.every((at, i) => at >= 0 && (i === 0 || at > (order[i - 1] as number)))).toBe(true); // prettier-ignore
    expect(side).toMatch(/<h3 class="lanstage-sched__zone">Main[^<]*<\/h3><p[^>]*>Welcome loop until 13:00, then Menu<\/p>/); // prettier-ignore
    expect(side).toContain('<h3 class="lanstage-sched__zone">Café</h3><p class="lanstage-small lanstage-muted">Nothing scheduled: the main spot shows what is new at the event</p>'); // prettier-ignore
    expect(side).toContain("Partners, every 60 min for 45 s, 12:00–22:00");
    expect(side).toMatch(/<li>Main[^<]* has nothing from 08:00 to 09:00<\/li>/);
    expect(side).toContain("<li>Welcome loop waits for Menu until 14:00</li>");
    expect(side).toMatch(/<details class="lanstage-card lanstage-sched__ask" id="lanstage-sched-at"><summary>/); // prettier-ignore
    // Every string is a message: no key reaches the page.
    expect(body).not.toMatch(/>[^<]*\bschedule\.[a-z_.]+/);
  });

  it("shows every zone on request: one day, the zones' names over their lanes, one now line", async () => {
    const body = tight((await page("/admin/screen/schedule?zone=all", "content")).body);
    const names = /<p class="lanstage-sched__head lanstage-sched__lane-names">(.*?)<\/p>/.exec(body)?.[1] ?? ""; // prettier-ignore
    expect(names).toContain("<span>Café</span>");
    expect(names).toMatch(/<span>Main[^<]*<\/span>/);
    expect(body.match(/<section class="lanstage-sched__day"/g)).toHaveLength(1);
    expect(count(body, 'class="lanstage-sched__now"')).toBe(1);
    expect(count(body, "lanstage-sched__now-badge")).toBe(1);
  });

  it("shows the day picked, kept in the address, and old links' week paging changes nothing", async () => {
    for (const url of [
      "/admin/screen/schedule?zone=main&day=2026-01-03",
      "/admin/screen/schedule?zone=main&from=2026-01-01&day=2026-01-03",
    ]) {
      // prettier-ignore
      const saturday = tight((await page(url, "content")).body);
      expect(saturday).toMatch(/day=2026-01-03" aria-current="page">Sat 3 Jan<\/a>/);
      expect(
        saturday.match(/<section class="lanstage-sched__day[^"]*" data-date="([^"]+)"/g),
      ).toEqual(['<section class="lanstage-sched__day" data-date="2026-01-03"']);
      // Now is Thursday's, which the page does not show; Now in the side stays.
      expect(saturday).not.toContain("lanstage-sched__now-badge");
      expect(saturday).toContain(">Now</h2>");
      // The zone picker keeps the day.
      expect(saturday).toContain(
        'href="/admin/screen/schedule?zone=all&amp;day=2026-01-03">All zones</a>',
      );
    }
  });

  it("places everything in a style block under the page's nonce, never in inline styles", async () => {
    const res = await page("/admin/screen/schedule", "content");
    const nonce = /'nonce-([^']+)'/.exec(String(res.headers["content-security-policy"]))?.[1];
    expect(nonce).toBeDefined();
    const quoted = (nonce ?? "").replace(/[+/=]/g, (ch) => `\\${ch}`);
    const style =
      new RegExp(`<style nonce="${quoted}">([^<]*)</style>`).exec(res.body)?.[1]?.trim() ?? "";
    expect(style).toMatch(
      /^#lanstage-sched-0\{--lanstage-sched-hours:14\}(#lanstage-sched-\d+\{top:[\d.-]+%(;height:[\d.]+%)?(;left:[\d.]+%;width:[\d.]+%)?\})+$/,
    );
    // 09:00 is an hour into the axis of 14 (08:00–22:00); Welcome loop and Menu share the width.
    expect(style).toContain(`{top:${((60 / 840) * 100).toFixed(4)}%;height:`);
    expect(style).toContain(";left:0.0000%;width:50.0000%}");
    expect(style).toContain(";left:50.0000%;width:50.0000%}");
    expect(res.body).not.toMatch(/ style="/);
    expect(res.body).toContain('href="/admin/screen/static/studio-schedule.css"');
    expect(res.body).not.toContain("studio-schedule.js");
    for (const file of ["studio-schedule.css", "studio-schedule-side.css"]) {
      const css = await call(h, "GET", `/admin/screen/static/${file}`, { host: "alpha.test" });
      expect(css.statusCode).toBe(200);
    }
  });

  it("names a crew item only to crew readers", async () => {
    const content = (await page("/admin/screen/schedule", "content")).body;
    expect(content).toContain("while a crew item runs");
    expect(content).not.toContain("Crew briefing");
    const crew = (await page("/admin/screen/schedule", "crewlead")).body;
    expect(crew).toContain("while “Crew briefing” runs");
  });

  it("picks one zone, and opens the default zone for a zone the event has not", async () => {
    const cafe = (await page("/admin/screen/schedule?zone=cafe", "content")).body;
    expect(cafe).toContain(
      '<a class="lanstage-chip" href="/admin/screen/schedule?zone=cafe&amp;day=2026-01-01" aria-current="page">Café</a>',
    );
    // Now names every zone's playlist; the calendar shows Café's only.
    expect(grid(cafe)).not.toContain("Welcome loop");
    expect(cafe).toContain("Nothing scheduled on these days");
    const unknown = await page("/admin/screen/schedule?zone=nowhere", "content");
    expect(unknown.statusCode).toBe(200);
    expect(unknown.body).toContain("Welcome loop");
  });

  it("opens on the first zone that has screens", async () => {
    await assign("cafe");
    const body = (await page("/admin/screen/schedule", "content")).body;
    expect(body).toMatch(/aria-current="page">Café<\/a>/);
    expect(grid(body)).not.toContain("Welcome loop");
  });
});
