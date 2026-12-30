/**
 * The Schedule page one day at a time (#1706, drawings sched-1280 and sched-390) on an event of
 * three zones and four days: every day can be picked, in every zone and for every zone; a few
 * days of one zone stay side by side; the editor's marks are there in both views; Now names every
 * zone, and "Worth a look" speaks of the day picked. The browser's half (nothing cut off at 1280
 * and 390 px) is studio-schedule-fit.browser.test.ts.
 */
import { describe, expect, it } from "vitest";
import { DAYS, NOW, ZONES, openedDay, schedulePage, weekly } from "./schedule-three-zones.js";

const tight = (body: string) => body.replace(/>\s+/g, ">").replace(/\s+</g, "<");
const page = (zone: string, day: string, days = DAYS, editable = false, nowMs = NOW) =>
  tight(String(schedulePage(zone, day, days, editable, nowMs).body));
const sections = (body: string) =>
  [...body.matchAll(/<section class="lanstage-sched__day([^"]*)" data-date="([^"]+)"/g)].map(
    (m) => `${m[2]}${m[1]}`,
  );
const side = (body: string) => /<aside class="lanstage-sched__side">(.*?)<\/aside>/.exec(body)?.[1] ?? ""; // prettier-ignore

describe("the schedule of three zones over four days", () => {
  it("reaches every day, one at a time, in every zone and for every zone", () => {
    for (const zone of ["all", ...ZONES.map((z) => z.key)]) {
      for (const day of DAYS) {
        const body = page(zone, day);
        expect(sections(body), `${zone} ${day}`).toEqual([day]);
        const picker = /<nav class="lanstage-chips lanstage-sched__pick" aria-label="Day">(.*?)<\/nav>/.exec(body)?.[1] ?? ""; // prettier-ignore
        for (const d of DAYS) {
          const link = `href="/admin/screen/schedule?zone=${zone}&amp;day=${d}"`;
          expect(picker).toContain(d === day ? `${link} aria-current="page">` : `${link}>`);
        }
      }
    }
  });

  it("opens past midnight on the evening before, whose column holds now, with the now line", () => {
    // Evening sponsors play the main hall to 02:00, so its axis runs on into the small hours.
    const late = Date.parse("2026-12-29T01:00:00Z");
    for (const zone of ["all", "main"]) {
      expect(openedDay(zone, late), zone).toBe("2026-12-28");
      const body = page(zone, openedDay(zone, late), DAYS, false, late);
      expect(body, zone).toContain('class="lanstage-sched__now"');
      expect(body, zone).toContain("lanstage-sched__now-badge");
    }
    // Once the day's column starts, and in the daytime, the page opens on today.
    expect(openedDay("all", Date.parse("2026-12-29T09:00:00Z"))).toBe("2026-12-29");
    expect(openedDay("all", NOW)).toBe("2026-12-28");
    // The entrance's day ends at midnight: past it, its column holds no now, so it opens on today.
    expect(openedDay("entrance", late)).toBe("2026-12-29");
  });

  it("names the zones over their lanes for every zone, and needs no head for one", () => {
    const all = page("all", DAYS[0] as string);
    expect(all).toContain(
      '<p class="lanstage-sched__head lanstage-sched__lane-names"><span>Entrance</span><span>Main hall</span><span>Café</span></p>',
    );
    expect(page("main", DAYS[0] as string)).toContain("lanstage-sched__grid--bare");
  });

  it("keeps two days of one zone side by side, the picker then a phone's", () => {
    const two = page("main", "2026-12-29", DAYS.slice(0, 2));
    expect(sections(two)).toEqual(["2026-12-28 lanstage-sched__day--off", "2026-12-29"]);
    expect(two).toContain('class="lanstage-chips lanstage-sched__pick lanstage-sched__pick--phone" aria-label="Day"'); // prettier-ignore
    expect(two).toContain('<h2 class="lanstage-sched__date">Mon 28 Dec</h2>');
  });

  it("names no false end in Now for a window that plays on past the two days read", () => {
    // A loop all day every day; in Main hall a lower window from 18:00 loses to it (#1717).
    const windows = [
      weekly("a", "entrance", "loop", 10, 0, 1440),
      weekly("b", "main", "loop", 10, 0, 1440),
      weekly("c", "main", "evening", 5, 1080, 1440),
    ];
    const now = (zone: string) => {
      const side = String(schedulePage(zone, DAYS[0] as string, DAYS, false, NOW, windows).body);
      return /<p class="lanstage-small lanstage-muted">([^<]*)<\/p>/.exec(side.slice(side.indexOf(">Now</h2>")))?.[1]; // prettier-ignore
    };
    expect(now("entrance")).toBe("Welcome loop, with no end in the next two days");
    expect(now("main")).toBe("Welcome loop, with no end in the next two days");
  });

  it("keeps the hour under the now badge unlabelled beside now's day, with another day picked", () => {
    // A PC shows the badge beside the days side by side; a phone hides it on the 29th (#1717).
    const two = page("main", "2026-12-29", DAYS.slice(0, 2));
    expect(two).toContain("lanstage-sched__now-badge lanstage-sched__now-badge--off");
    expect(two).toContain('<span class="lanstage-sched__hour--covered">15:00</span>');
  });

  it("keeps the editor's marks in both views: the axis, the day, the lane, the window and its edge", () => {
    for (const body of [
      page("all", "2026-12-28", DAYS, true),
      page("main", "2026-12-28", DAYS.slice(0, 2), true),
    ]) {
      // prettier-ignore
      expect(body).toMatch(/class="lanstage-sched__grid[^"]* lanstage-sched__grid--edit" data-axis="\d+ \d+"/); // prettier-ignore
      expect(body).toContain('data-date="2026-12-28"');
      expect(body).toContain('<div class="lanstage-sched__lane" data-zone="main">');
      expect(body).toMatch(/<button id="lanstage-sched-\d+" type="button" class="lanstage-sched__block" popovertarget="[^"]+" title="[^"]+" data-window="w2" data-drag>/); // prettier-ignore
      expect(body).toContain('<span class="lanstage-sched__resize" data-resize aria-hidden="true"></span>'); // prettier-ignore
    }
  });

  it("draws the evening sponsors dashed while they wait, and filled from 23:00", () => {
    const main = page("main", "2026-12-28");
    // 18:00–18:15 is too short for a line; the menu's hour names the window, the loop's wait follows.
    expect(main).toMatch(
      /lanstage-sched__piece--waits"><\/span><span id="lanstage-sched-\d+" class="lanstage-sched__piece lanstage-sched__piece--waits"><span class="lanstage-sched__line">Evening sponsors<\/span><span class="lanstage-sched__line lanstage-sched__more">Waits for Menu<\/span><\/span><span id="lanstage-sched-\d+" class="lanstage-sched__piece lanstage-sched__piece--waits"><span class="lanstage-sched__line">Waits for Welcome loop<\/span><\/span>/,
    );
    expect(main).toMatch(
      /lanstage-sched__piece--plays[^"]*"><span class="lanstage-sched__line">Evening sponsors<\/span><span class="lanstage-sched__line lanstage-sched__more">23:00–02:00<\/span>/,
    );
    expect(main).toContain('<span class="lanstage-sched__hour--covered">15:00</span>');
    expect(main).toContain("<span>14:00</span>");
  });

  it("says Now for every zone, also with one zone picked, as drawn", () => {
    const now = side(page("main", "2026-12-28"));
    expect(now).toContain('<h3 class="lanstage-sched__zone">Entrance</h3><p class="lanstage-small lanstage-muted">Welcome loop until midnight</p>'); // prettier-ignore
    expect(now).toContain('<h3 class="lanstage-sched__zone">Main hall</h3><p class="lanstage-small lanstage-muted">Welcome loop until 18:15, then Menu</p>'); // prettier-ignore
    expect(now).toContain('<h3 class="lanstage-sched__zone">Café</h3><p class="lanstage-small lanstage-muted">Menu until 20:00</p>'); // prettier-ignore
    // Every zone has the same break: one line, as drawn.
    expect(side(page("all", "2026-12-28")).match(/Partners loop, every 60 min for 45 s, 12:00–22:00/g)).toHaveLength(1); // prettier-ignore
  });

  it("speaks in Worth a look of the zones shown on the day picked: their gaps and waits", () => {
    const main = side(page("main", "2026-12-29"));
    expect(main).toContain("<li>Welcome loop waits for Menu until 19:15</li>");
    expect(main).toContain("<li>Evening sponsors waits for Welcome loop until 23:00</li>");
    expect(main).not.toContain("Entrance has nothing");
    const all = side(page("all", "2026-12-29"));
    expect(all).toMatch(/<li>Entrance has nothing from \d\d:00 to 07:00<\/li>/);
    expect(all).toMatch(/<li>Café has nothing from \d\d:00 to 10:00<\/li>/);
    // Six lines, then how many more.
    expect(all).toMatch(/<li class="lanstage-muted">and \d+ more<\/li>/);
  });

  it("keeps Worth a look's gaps within the day picked, also beside the next day", () => {
    const two = side(page("entrance", "2026-12-28", DAYS.slice(0, 2)));
    expect(two.match(/<li>Entrance has nothing from [^<]+<\/li>/g)).toEqual([
      "<li>Entrance has nothing from 06:00 to 07:00</li>",
    ]);
  });
});
