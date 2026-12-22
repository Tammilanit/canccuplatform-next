import { describe, expect, it } from "vitest";
import { buildRegions, shownAt } from "../src/compose/build.js";
import type { BuildInput, RegionView } from "../src/compose/build.js";
import { directorOrder } from "../src/compose/director.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import {
  HOURS_MARKS,
  MILESTONE_HOLD_MS,
  ONLINE_MARKS,
  crossedMarks,
  milestoneView,
} from "../src/compose/milestones.js";
import { photoPop as popAt } from "../src/compose/photos.js";
import type { PhotoRow } from "../src/compose/photos.js";
import { viewOf } from "../src/compose/widgets.js";
import type { AgendaItem, ZoneFacts } from "../src/compose/widgets.js";
import { shownAt as playerShownAt } from "../player/src/rotation.js";
import { WIDGETS } from "../src/studio/region-views.js";
import { nameOf, translator } from "../src/studio/messages.js";

// The milestone, photo_pop and next_chip widgets (#919; docs/design/widgets.md).
const NOW = Date.parse("2026-01-01T12:00:00Z");
const MIN = 60_000;

const item = (id: string, startsInMin: number, extra: Partial<AgendaItem> = {}): AgendaItem => ({
  id,
  title: `Item ${id}`,
  kind: "tournament",
  starts_at: new Date(NOW + startsInMin * MIN).toISOString(),
  ends_at: null,
  delay_minutes: 0,
  location: "Stage",
  visibility: "public",
  ...extra,
});

function facts(over: Partial<ZoneFacts> = {}): ZoneFacts {
  return {
    now: new Date(NOW),
    timeZone: "UTC",
    origin: "https://demo.example",
    eventName: "Demo Event",
    logoUrl: null,
    agenda: { current: [], next: [] },
    venue: null,
    ticker: { text: null, until: null, source: null },
    ...over,
  };
}

const input = (
  regions: Record<string, Record<string, unknown>>,
  over: Partial<ZoneFacts> = {},
): BuildInput => ({
  zone: { key: "main", layoutId: null, regions },
  windowLayoutId: null,
  themeLayouts: [],
  portrait: false,
  facts: facts(over),
});

const regionOf = (built: { regions: RegionView[] }, id: string): RegionView => {
  const found = built.regions.find((r) => r.id === id);
  if (found === undefined) throw new Error(`no region ${id}`);
  return found;
};

const photo = (id: string, createdAt: number): PhotoRow => ({
  id,
  url: `/api/screen/files/${id}.jpg`,
  caption: `Caption ${id}`,
  author_name: "Player One",
  posted_at: new Date(createdAt).toISOString(),
  created_at: createdAt,
});

// Counted in 10-second slots, as written; the event's slot is 45 s by default (#1184).
const photoPop = (p: PhotoRow[], now: number) => popAt(p, now, 10_000);

describe("photo_pop", () => {
  it("holds each photo for the event's slot, 45 s by default, with its start for the indicator (#1184)", () => {
    const view = popAt([photo("new", NOW - 4000)], NOW).view;
    expect(view).toMatchObject({ since: new Date(NOW - 4000).toISOString(), until: new Date(NOW + 41_000).toISOString() }); // prettier-ignore
    expect(popAt([photo("new", NOW - 4000)], NOW, 30_000).view?.until).toBe(new Date(NOW + 26_000).toISOString()); // prettier-ignore
  });

  it("shows the newest photo for its 10-second pop slot, then nothing, so it joins the wall", () => {
    const photos = [photo("old", NOW - 3_600_000), photo("new", NOW - 4000)];
    const during = photoPop(photos, NOW);
    expect(during.view).toEqual({
      url: "/api/screen/files/new.jpg",
      caption: "Caption new",
      author_name: "Player One",
      posted_at: new Date(NOW - 4000).toISOString(),
      since: new Date(NOW - 4000).toISOString(),
      until: new Date(NOW + 6000).toISOString(),
    });
    // The zone is built again when the slot ends.
    expect(during.changesAt).toBe(NOW + 6000);
    expect(photoPop(photos, NOW + 6000).view).toBeNull();
    expect(photoPop([], NOW).view).toBeNull();
  });

  it("pops photos that came together one after another, and plans the next pop's start", () => {
    const photos = [photo("a", NOW - 2000), photo("b", NOW - 1000)];
    expect(photoPop(photos, NOW).view?.url).toBe("/api/screen/files/a.jpg");
    expect(photoPop(photos, NOW).changesAt).toBe(NOW + 8000);
    expect(photoPop(photos, NOW + 8000).view?.url).toBe("/api/screen/files/b.jpg");
    // Before a slot starts, its start is the next change.
    expect(photoPop([photo("c", NOW + 5000)], NOW)).toEqual({ view: null, changesAt: NOW + 5000 });
  });

  it("is the widget's view while a photo pops, empty otherwise", () => {
    const pop = photoPop([photo("new", NOW - 1000)], NOW).view;
    expect(viewOf("photo_pop", {}, facts({ photoPop: pop })).empty).toBe(false);
    expect(viewOf("photo_pop", {}, facts({ photoPop: null })).empty).toBe(true);
    expect(viewOf("photo_pop", {}, facts()).empty).toBe(true);
  });
});

describe("next_chip", () => {
  it("is the zone's next public item: its title, start and place", () => {
    const view = viewOf("next_chip", {}, facts({ agenda: { current: [], next: [item("a", 12)] } }));
    expect(view).toMatchObject({
      empty: false,
      label: "Item a",
      target_at: new Date(NOW + 12 * MIN).toISOString(),
      starts_text: "12:12",
      location: "Stage",
    });
  });

  it("is empty when nothing public is ahead, and stale when the agenda did not answer", () => {
    const crew = item("c", 5, { visibility: "crew" });
    expect(viewOf("next_chip", {}, facts({ agenda: { current: [], next: [crew] } })).empty).toBe(
      true,
    );
    const down = viewOf("next_chip", {}, facts({ agenda: null }));
    expect(down).toMatchObject({ empty: true, stale: true });
  });

  it("never takes a turn: it is drawn inside its box over the box's own turns", () => {
    const zone = { rail: { widgets: [{ widget: "agenda_now" }, { widget: "next_chip" }] } };
    const agenda = { current: [item("now", -5)], next: [item("a", 12)] };
    const rail = regionOf(buildRegions(input(zone, { agenda })), "rail");
    expect(rail.widgets.map((w) => w.widget)).toEqual(["agenda_now", "next_chip"]);
    expect(rail.widgets[1]?.view.empty).toBe(false);
    expect(rail.order).toEqual([0]);
    // Alone in a box it leaves the box to its idle choice.
    const alone = { rail: { widgets: [{ widget: "next_chip" }], skip_empty: false } };
    expect(regionOf(buildRegions(input(alone, { agenda })), "rail").order).toEqual([]);
  });
});

describe("milestone", () => {
  // #1328: the milestone is on every built-in rail, and its card is empty but for 5 minutes after
  // a mark; `skip_empty: false` gave such a rail an empty turn every cycle.
  it("never takes a turn while it is empty, whatever skip_empty says", () => {
    const rail = regionOf(buildRegions(input({ rail: { skip_empty: false } })), "rail");
    const at = rail.widgets.findIndex((w) => w.widget === "milestone");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(rail.widgets[at]?.view.empty).toBe(true);
    expect(rail.order).not.toContain(at);
    expect(rail.order.length).toBeGreaterThan(0);
  });

  it("counts round numbers, each mark at or under the count", () => {
    expect(ONLINE_MARKS.slice(0, 4)).toEqual([50, 100, 150, 200]);
    expect(HOURS_MARKS.slice(0, 4)).toEqual([100, 250, 500, 1000]);
    expect(crossedMarks({ online: 212, hours: 99.5 })).toEqual([
      { kind: "online", value: 50 },
      { kind: "online", value: 100 },
      { kind: "online", value: 150 },
      { kind: "online", value: 200 },
    ]);
    expect(crossedMarks({ online: null, hours: 1000 })).toEqual(
      [100, 250, 500, 1000].map((value) => ({ kind: "hours", value })),
    );
    expect(crossedMarks({ online: 49, hours: null })).toEqual([]);
  });

  it("shows the newest mark reached for 5 minutes, the highest of those reached at once", () => {
    const at = NOW - MIN;
    const reached = [
      { kind: "hours" as const, value: 500, reached_at: NOW - 3_600_000 },
      { kind: "online" as const, value: 150, reached_at: at },
      { kind: "online" as const, value: 200, reached_at: at },
    ];
    const shown = milestoneView(reached, NOW);
    expect(shown.view).toEqual({
      kind: "online",
      value: 200,
      value_text: "200",
      label: "online",
      text: "200 online",
      reached_at: new Date(at).toISOString(),
      until: new Date(at + MILESTONE_HOLD_MS).toISOString(),
    });
    expect(shown.changesAt).toBe(at + MILESTONE_HOLD_MS);
    expect(milestoneView(reached, at + MILESTONE_HOLD_MS).view).toBeNull();
    const hours = milestoneView([{ kind: "hours", value: 1000, reached_at: NOW }], NOW).view;
    expect(hours).toMatchObject({ value_text: "1,000", label: "hours played" });
    expect(hours?.text).toBe("1,000 hours played");
  });

  it("holds the card for the event's milestone_minutes when set (#1486)", () => {
    const reached = [{ kind: "online" as const, value: 200, reached_at: NOW - 6 * MIN }];
    expect(milestoneView(reached, NOW).view).toBeNull();
    const longer = milestoneView(reached, NOW, 10 * MIN);
    expect(longer.view?.until).toBe(new Date(NOW + 4 * MIN).toISOString());
    expect(longer.changesAt).toBe(NOW + 4 * MIN);
  });

  it("is the widget's view while it holds, empty otherwise", () => {
    const view = milestoneView([{ kind: "online", value: 100, reached_at: NOW }], NOW).view;
    expect(viewOf("milestone", {}, facts({ milestone: view })).empty).toBe(false);
    expect(viewOf("milestone", {}, facts({ milestone: null })).empty).toBe(true);
  });
});

describe("the queue jumps of the new widgets", () => {
  const feature = (widget: string, view: Record<string, unknown> = {}, dwell = 10) => ({
    widget,
    dwell_seconds: dwell,
    view: { qr: null, stale: false, empty: false, ...view },
  });
  const until = (ms: number) => new Date(NOW + ms).toISOString();

  it("a milestone holds a rail of any rotation until its end, on the server and the screen", () => {
    const rail = {
      id: "rail",
      rotation: "sequence" as const,
      order: [0, 1, 2],
      widgets: [
        feature("agenda_now"),
        feature("countdown"),
        feature("milestone", { until: until(MILESTONE_HOLD_MS) }),
      ],
    };
    for (const at of [NOW, NOW + 60_000, NOW + MILESTONE_HOLD_MS - 1]) {
      expect(shownAt(rail, "main", at)?.widget).toBe("milestone");
      expect(playerShownAt(rail, "main", at).index).toBe(2);
    }
    expect(shownAt(rail, "main", NOW + MILESTONE_HOLD_MS)?.widget).not.toBe("milestone");
  });

  it("a photo pop holds its box for its slot, over a slideshow", () => {
    const hero = {
      id: "hero",
      rotation: "director" as const,
      order: [0, 1],
      widgets: [feature("playlist", {}, 300), feature("photo_pop", { until: until(10_000) })],
    };
    expect(shownAt(hero, "main", NOW)?.widget).toBe("photo_pop");
    expect(playerShownAt(hero, "main", NOW + 9999).index).toBe(1);
    expect(shownAt(hero, "main", NOW + 10_000)?.widget).toBe("playlist");
  });

  it("a surge still jumps only in the Director's rotation", () => {
    const since = new Date(NOW - 5000).toISOString();
    const rail = {
      id: "rail",
      rotation: "sequence" as const,
      order: [0, 1],
      widgets: [feature("agenda_now", {}, 3600), feature("hot_game", { since })],
    };
    expect(shownAt(rail, "main", NOW)?.widget).toBe("agenda_now");
    expect(playerShownAt(rail, "main", NOW).index).toBe(0);
  });
});

describe("where the new widgets are offered", () => {
  it("puts the milestone card on the built-in rails, after now and next and the countdown", () => {
    const pulse = BUILT_IN_LAYOUTS.find((l) => l.id === "pulse");
    const rail = pulse?.regions.find((r) => r.id === "rail");
    expect(rail?.widgets.map((w) => w.widget)).toEqual(["agenda_now", "countdown", "milestone"]);
  });

  it("orders the photo pop after the wall and the milestone after the numbers in the Director", () => {
    const types = ["milestone", "photo_pop", "stats", "photo", "countdown"];
    const order = directorOrder(
      types.map((widget) => ({ widget })),
      [0, 1, 2, 3, 4],
    );
    expect(order.map((i) => types[i])).toEqual([
      "countdown",
      "photo",
      "photo_pop",
      "stats",
      "milestone",
    ]);
  });

  it("offers all three in Studio's widget list, each named in words", () => {
    const t = translator("en");
    const names = {
      milestone: "Milestone",
      photo_pop: "New photo pop",
      next_chip: "Next starts in",
    };
    for (const [type, name] of Object.entries(names)) {
      expect(WIDGETS).toContain(type);
      expect(nameOf(t, "widget", type)).toBe(name);
    }
  });
});
