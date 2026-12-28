/**
 * The Scenes page's parts as the server draws them (#1705, the accepted drawings scenes-1280,
 * scenes-390 and scene-390): the top card, the list, the reasons, the run of show's kinds, the
 * zones, the layouts and "More". The round trip and the clicks are scene-editor.browser.test.ts.
 */
import { describe, expect, it } from "vitest";
import { addable, draftStep, formProblem, freeKey, insertAt } from "../src/scene-form.js";
import { scenesPageView } from "../src/scene-views.js";
import type { ZoneSceneView } from "../src/scene-views.js";
import { moreWords, whenWords } from "../src/scene-words.js";
import { pickScene } from "../src/scene-eval.js";
import { PRESETS } from "../src/scenes.js";
import type { Scene } from "../src/scenes.js";
import type { LayoutChoice } from "../src/cues/screen.js";

const [QUIET, WIND, , PEAK, DAYTIME] = PRESETS as [Scene, Scene, Scene, Scene, Scene];
const NAMES: Record<string, string> = { main: "Main hall", entrance: "Entrance" };
const KINDS = [
  { key: "tournament", name: "Tournament" },
  { key: "ceremony", name: "Ceremony" },
  { key: "doors", name: "Doors" },
  { key: "quiet_hours", name: "Quiet hours" },
  { key: "meal", name: "Dinner" },
];
const at = (zone: string, scene: string | null, since = "2026-12-28T14:47:00Z"): ZoneSceneView => ({
  zone_key: zone,
  scene_key: scene,
  since,
  why: "always",
});
const LAYOUTS: LayoutChoice[] = [
  {
    id: "pulse",
    name: "One big",
    aspect: "16:9",
    grid: { columns: 2, rows: 1 },
    areas: [{ column: 1, row: 1, columns: 1, rows: 1 }],
  },
  {
    id: "neon_wall",
    name: "Neon wall",
    aspect: "16:9",
    grid: { columns: 1, rows: 1 },
    areas: [{ column: 1, row: 1, columns: 1, rows: 1 }],
  },
];
const draw = (o: {
  edit?: Scene | null;
  now?: ZoneSceneView[];
  scenes?: readonly Scene[];
  layouts?: LayoutChoice[] | null;
  canWrite?: boolean;
}) =>
  String(
    scenesPageView({
      scenes: o.scenes ?? PRESETS,
      revision: 2,
      zones: ["main", "entrance"],
      now: o.now ?? [at("main", "daytime"), at("entrance", "daytime", "2026-12-28T14:50:00Z")],
      crew: null,
      days: [{ date: "2026-12-28", bands: [{ from: "00:00", to: "24:00", scene: "daytime" }] }],
      chartZone: "main",
      edit: o.edit ?? null,
      canWrite: o.canWrite ?? true,
      canTake: true,
      timeZone: "UTC",
      zoneName: (z) => NAMES[z] ?? z,
      kinds: KINDS,
      layouts: o.layouts === undefined ? LAYOUTS : o.layouts,
    }),
  );
const text = (page: string) => page.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const top = (page: string) =>
  page.slice(page.indexOf("moments-scenes-top"), page.indexOf("moments-scenes-split"));

describe("the top card", () => {
  it("says what is on, where and since when, with the crew button and the bars in one card", () => {
    const card = top(draw({}));
    expect(text(card)).toContain("Now: Daytime");
    expect(text(card)).toContain("In Main hall and Entrance, since 14:47");
    expect(card).toContain("Peak now");
    expect(card).toContain("moments-bands__bar");
    expect(text(card)).toContain("Quiet Wind down Doors Peak Daytime");
  });

  it("lists zones on different scenes one per line", () => {
    const card = top(draw({ now: [at("main", "daytime"), at("entrance", "peak")] }));
    expect(card.match(/<li>/g)).toHaveLength(2);
    expect(text(card)).toContain("Daytime in Main hall, since 14:47");
    expect(text(card)).toContain("Peak in Entrance, since 14:47");
  });
});

describe("the list", () => {
  it("gives a reader no editor link, and says in each row what the scene changes", () => {
    const page = draw({ canWrite: false });
    expect(page).not.toContain("scenes?edit=");
    expect(page).not.toContain("moments-scene-row__go");
    expect(text(page)).toContain("Peak");
    expect(text(page)).toContain("a step livelier · stage: peak");
    expect(text(page)).toContain("stage: quiet hours · quiet mode");
  });

  it("keeps the editor link without the changes line for an organiser", () => {
    const page = draw({});
    expect(page).toContain("scenes?edit=peak");
    expect(text(page)).not.toContain("a step livelier · stage: peak");
  });

  it("takes the width with none chosen, says which is on, and offers New", () => {
    const page = draw({});
    expect(page).not.toContain("moments-scenes-page--editing");
    expect(page).not.toContain("moments-editor");
    expect(page).toMatch(/Daytime <span class="lanstage-badge lanstage-badge--ok">On now/);
    expect(page).toContain('href="/moments/scenes?new=1"');
    expect(page).toContain('aria-label="Move Peak up"');
    expect(page).not.toContain('aria-label="Move Quiet up"');
  });

  it("marks the chosen scene and opens its editor beside it", () => {
    const page = draw({ edit: PEAK });
    expect(page).toContain("moments-scenes-page--editing");
    expect(page).toMatch(/moments-scene-row--chosen"\s+id="scene-peak"/);
    expect(page).toContain('href="/moments/scenes?edit=peak" aria-current="true"');
    expect(page).toContain('href="/moments/scenes">‹ Scenes</a>');
  });

  it("reads each scene's reasons in words, by the kinds' names", () => {
    expect(whenWords(QUIET)).toBe("Quiet hours are on");
    expect(whenWords(WIND)).toBe("Quiet hours start within 60 min");
    expect(whenWords(PEAK)).toBe("Tournament or Ceremony is on, or the crew button");
    expect(whenWords(DAYTIME)).toBe("Always, when nothing above fits");
    const named = (k: string) => KINDS.find((x) => x.key === k)?.name ?? k;
    const all: Scene = {
      ...DAYTIME,
      when: [
        { type: "time", from: "22:00", to: "03:00" },
        { type: "agenda", kinds: ["meal"], starts_within_minutes: 15 },
        { type: "checkins", over: 30 },
        { type: "presence", over: 10, under: 90 },
        { type: "presence", under: 5 },
        { type: "games" },
      ],
    };
    expect(whenWords(all, named)).toBe(
      "Between 22:00 and 03:00, or Dinner starts within 15 min, or over 30 check-ins an hour, or between 10 and 90 people online, or under 5 people online, or a game is surging",
    );
  });
});

describe("Comes on when one of these is true", () => {
  it("shows only the reasons a scene has, each with a remove button, and adds the rest", () => {
    const page = draw({ edit: PEAK });
    expect(page.match(/class="moments-reason"/g)).toHaveLength(2);
    expect(page).toContain('aria-label="Remove: The run of show has"');
    expect(page).toContain('aria-label="Remove: Crew presses the button"');
    const add = page.slice(page.indexOf("+ Add another reason"));
    for (const words of [
      "Time of day",
      "The run of show",
      "Check-ins an hour",
      "People online, over, under or between",
      "A game surging",
    ])
      expect(text(add)).toContain(words);
    expect(text(add)).not.toContain("The crew button");
    expect(addable(PEAK)).toEqual(["time", "agenda", "checkins", "presence", "games"]);
  });

  // #1709 review: a scene with both bounds is on only between them (scene-eval.ts), and its words
  // say so in the editor and the list, never "or".
  it("words People online with both bounds as the range the scene comes on in", () => {
    const busy: Scene = {
      ...DAYTIME,
      key: "busy",
      when: [{ type: "presence", over: 10, under: 90 }],
    };
    const on = (online: number) =>
      pickScene(
        [busy],
        {
          now: 0,
          timeZone: "UTC",
          items: [],
          checkinsLastHour: 0,
          online,
          surging: false,
          crew: null,
        },
        "main",
        null,
      ) !== null;
    expect([5, 50, 400].map(on)).toEqual([false, true, false]);
    expect(whenWords(busy)).toBe("Between 10 and 90 people online");
    const reason = text(draw({ edit: busy }));
    expect(reason).toContain("People online over and under");
    expect(reason).not.toContain("or under");
  });

  it("says Always for a scene with none", () => {
    const page = draw({ edit: DAYTIME });
    expect(page).not.toContain('class="moments-reason"');
    expect(text(page)).toContain("Always, when nothing above fits.");
  });

  it("adds a reason with a value that saves and removes one, saving nothing", () => {
    const added = draftStep({ add: "agenda" }, DAYTIME, ["doors", "meal"]);
    expect(added.when).toEqual([{ type: "agenda", kinds: ["doors"] }]);
    expect(draftStep({ add: "crew" }, PEAK, []).when).toEqual(PEAK.when);
    expect(draftStep({ drop: "0" }, PEAK, []).when).toEqual([{ type: "crew", minutes: 30 }]);
    expect(formProblem({ ...DAYTIME, when: [{ type: "agenda", kinds: [] }] })).toContain(
      "Pick at least one kind",
    );
    expect(formProblem({ ...DAYTIME, when: [{ type: "crew", minutes: Number.NaN }] })).toContain(
      "1 to 720 minutes",
    );
    expect(formProblem(PEAK)).toBeNull();
  });
});

describe("the run of show's kinds", () => {
  it("are picked by name, is on or starts within", () => {
    const page = draw({ edit: WIND });
    expect(page).toMatch(/name="c0_kinds"\s+value="quiet_hours"\s+checked\s*\/><span>Quiet hours</);
    expect(page).toMatch(/<option value="within" selected>starts within<\/option>/);
    expect(page).toMatch(/name="c0_within"[^>]*value="60"/);
    const more = page.slice(page.indexOf("+ Kind"), page.indexOf("moments-reason__mode"));
    expect(text(more)).toContain("Tournament Ceremony Doors Dinner");
  });
});

describe("zones and layouts", () => {
  it("are Every zone or Only some…, and one layout picker per zone, As the zone has it first", () => {
    const page = draw({
      edit: {
        ...PEAK,
        zones: ["entrance"],
        then: { ...PEAK.then, layouts: { entrance: "neon_wall" } },
      },
    });
    expect(page).toMatch(/name="zone_mode"\s+value="some"\s+checked/);
    expect(page).toMatch(/name="zone"\s+value="entrance"\s+checked\s*\/><span>Entrance</);
    expect(text(page)).toContain("Layout in Main hall");
    expect(text(page)).toContain("Layout in Entrance");
    const entrance = page.slice(page.indexOf("Layout in Entrance"));
    expect(
      text(entrance.slice(entrance.indexOf("<label", entrance.indexOf("moments-pick__menu")))),
    ).toMatch(/^[^A-Za-z]*As the zone has it One big Neon wall/);
    expect(entrance).toMatch(/name="layout_entrance"\s+value="neon_wall"\s+checked/);
    expect(entrance).toContain("<rect");
  });

  // #1709 review: Screen lists Living first, as Studio's zone editor does, so a scene on Living
  // reads under Studio's name and is not called gone.
  it("names a scene's Living as Studio does, not as gone from the theme", () => {
    const living: LayoutChoice = { ...(LAYOUTS[0] as LayoutChoice), id: "living", name: "Living" };
    const page = draw({
      edit: { ...PEAK, then: { ...PEAK.then, layouts: { main: "living" } } },
      layouts: [living, ...LAYOUTS],
    });
    const main = page.slice(
      page.indexOf("Layout in Main hall"),
      page.indexOf("Layout in Entrance"),
    );
    expect(main).toMatch(/name="layout_main"\s+value="living"\s+checked/);
    const face = main.slice(main.indexOf("data-pick-face"), main.indexOf("</summary>"));
    expect(text(face)).toContain("Living");
    expect(page).not.toContain("no longer in the theme");
  });

  it("shows a stored layout by its id, not as gone, when the screens do not answer", () => {
    const page = draw({
      edit: { ...PEAK, then: { ...PEAK.then, layouts: { main: "neon_wall" } } },
      layouts: null,
    });
    expect(page).toMatch(/name="layout_main"\s+value="neon_wall"\s+checked\s*\/>/);
    expect(text(page)).toContain("neon wall");
    expect(page).not.toContain("no longer in the theme");
    expect(text(page)).toContain("The screens do not answer just now");
  });
});

describe("More", () => {
  it("is closed and says in its line what in it is set", () => {
    expect(draw({ edit: PEAK })).toMatch(/<details class="moments-more">/);
    expect(moreWords(PEAK)).toBe(
      "Colours, sound, what the main spot leaves out, how long it stays",
    );
    const set: Scene = {
      ...PEAK,
      then: {
        ...PEAK.then,
        palette: { primary: "#112233" },
        sound: false,
        quiet: true,
        hero_off: ["hot_game"],
      },
      hold_minutes: 20,
    };
    expect(moreWords(set)).toBe(
      "Set: own colours, sound off, quiet mode, the main spot leaves out hot game, holds 20 min",
    );
  });
});

describe("a new scene", () => {
  it("gets a key from its name and goes just above the first that always holds", () => {
    expect(freeKey(PRESETS, "Late peak")).toBe("late-peak");
    expect(freeKey(PRESETS, "Peak")).toBe("peak-2");
    expect(freeKey(PRESETS, "Äänet")).toBe("aanet");
    expect(freeKey(PRESETS, "!!")).toBe("scene");
    expect(insertAt(PRESETS)).toBe(4);
    expect(insertAt(PRESETS.slice(0, 4))).toBe(4);
  });
});
