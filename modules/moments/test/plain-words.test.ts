/**
 * The Moments pages in the organiser's words (#1697): no event names, keys or codes where a name
 * or a sentence exists, each view drawn as the server draws it. The stored values stay as they
 * are; only what the page shows changes.
 */
import { describe, expect, it } from "vitest";
import { html, innerWordProblems } from "@lanstage/ui";
import type { RuleView } from "../src/rules.js";
import { rulesView } from "../src/rules-view.js";
import { roundsShort, triggerShort } from "../src/story/picker.js";
import { presetOf } from "../src/story/presets.js";
import type { Story } from "../src/story/model.js";
import { describeStory, sharedPlaceholders } from "../src/story/describe.js";
import { DEFAULT_TIMING } from "../src/story/timing.js";
import { roundsCard } from "../src/story/builder-rounds.js";
import { roundColumns } from "../src/story/builder-steps.js";
import { composerForm, previewView } from "../src/announce/views.js";
import type { ComposerState, Preview } from "../src/announce/views.js";
import { historyView } from "../src/settings-views.js";
import { onAirView } from "../src/views.js";
import type { MomentView } from "../src/views.js";
import { PRESETS } from "../src/scenes.js";
import { scenesPageView } from "../src/scene-views.js";
import { logView } from "../src/cues/log-view.js";
import { packCard } from "../src/cues/editor-side.js";
import { cueEditor } from "../src/cues/cue-form.js";
import { BUILTIN_CUES, DEFAULT_SOUND_SETTINGS } from "../src/cues/catalog.js";

const NAMES: Record<string, string> = { main: "Main hall", entrance: "Entrance" };
const zoneName = (z: string) => NAMES[z] ?? z;
/** The words a page shows: tags out, white space folded, entities as the browser reads them. */
const said = (h: unknown) =>
  String(h)
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
/** A preset as a fresh copy; a missing key fails the test. */
const copy = (s: Story | undefined): Story => {
  if (s === undefined) throw new Error("no such preset");
  return JSON.parse(JSON.stringify(s)) as Story;
};

const rule = (id: string, on: string[]): RuleView => ({
  rule_id: id,
  on,
  template: "x",
  templates: ["x"],
  enabled: true,
  class: "tournament",
  regions: ["hero"],
  ttl_seconds: 120,
  zones: [],
  cue: null,
  revision: 0,
});

describe("the Moments pages in plain words (#1697)", () => {
  it("says when each built-in rule fires in words, the modules by their names", () => {
    const page = String(
      rulesView(
        [
          rule("match_called", ["tournament.match.called"]),
          rule("standings", ["tournament.leaderboard.changed"]),
          rule("finals_result", ["tournament.match.finished"]),
          rule("pizza", [
            "pizza.order.opened",
            "pizza.order.closing",
            "pizza.order.placed",
            "pizza.order.changed",
            "pizza.order.arrived",
            "pizza.order.reopened",
            "pizza.order.reverted",
          ]),
          rule("hot_game", ["games.surge.started"]),
        ],
        { zones: ["main"], zoneName, cues: [], canWrite: true },
      ),
    );
    const words = said(page);
    expect(words).toContain("When a match is called");
    expect(words).toContain("When the standings change");
    expect(words).toContain("When a final ends");
    expect(words).toContain("When a food order opens, is about to close, is placed or changes");
    expect(words).toContain("When a game surges");
    expect(words).toContain("Food and Games");
    expect(words).not.toMatch(/tournament\.|pizza\.|games\.|pizza and games modules/);
    expect(innerWordProblems(page)).toEqual([]);
  });

  it("lists a storyboard's triggers and ends with the builder's labels", () => {
    const quiet = copy(presetOf("quiet_hours_soon"));
    expect(quiet.triggers.map(triggerShort)).toEqual(["A quiet hours item starts"]);
    const called = copy(presetOf("match_called"));
    expect(called.triggers.map(triggerShort)).toEqual(["A match is called"]);
    expect(roundsShort(called)).toContain("until a match starts");
    expect(roundsShort(called)).not.toContain("tournament.");
    const champion = copy(presetOf("champion"));
    expect(champion.triggers.map(triggerShort)).toEqual([
      "A match ends · a final",
      "By hand, from On air",
    ]);
  });

  it("names the builder's cues, and puts a plain label on each placeholder chip", () => {
    const st = copy(presetOf("starting_soon"));
    const d = describeStory(st, DEFAULT_TIMING, () => 0);
    const cues = ["tournament.start", "tournament.pre"];
    const rounds = said(roundsCard(st, d, cues));
    expect(rounds).toContain("♪ Tournament starts");
    expect(rounds).not.toContain("tournament.start");
    const placeholders = sharedPlaceholders(st);
    const step = String(
      roundColumns({ story: st, d, cues, step: 0, canWrite: true, placeholders, sample: (x) => x }),
    );
    expect(said(step)).not.toMatch(/\(story\.[a-z_]+\.\d+\)/);
    expect(step).toContain(`href="/moments/cues/new?name=story.starting_soon.1"`);
    // The chip inserts the token, and shows what it stands for.
    expect(step).toMatch(/data-insert="\{item\.starts_in\}"[^>]*>\s*Time to the item\s*</);
    expect(step).toMatch(/data-insert="\{now\.day\}"[^>]*>\s*Today\s*</);
    const chips = [...step.matchAll(/data-insert="[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1] ?? "");
    expect(chips.length).toBeGreaterThan(3);
    for (const c of chips) expect(c).not.toMatch(/[{}.]/);
  });

  it("draws the composer's zones by name, a free placeholder as a word, the item without a token", () => {
    const state: ComposerState = {
      title: "Food is here",
      body: "Pick up at {place}.",
      level: "info",
      level_was: "info",
      placement: "auto",
      icon: "info",
      channels: { screen: true, ticker: false, discord: false, push: false },
      zones: [],
      duration_seconds: 600,
      item_id: "",
      when: "now",
      at_local: "",
      minutes_before: 10,
      variables: {},
      template_key: "food",
    } as unknown as ComposerState;
    const page = String(
      composerForm({
        state,
        templates: [],
        zones: ["entrance", "main"],
        zoneName,
        items: [],
        timeZone: "UTC",
        canSaveTemplate: false,
        previewed: false,
      }),
    );
    const words = said(page);
    expect(words).toContain("Main hall");
    expect(words).toContain("Entrance");
    expect(page).toMatch(/<label class="lanstage-field__label" for="var_place">Place<\/label/);
    expect(words).toContain("Run-of-show item");
    expect(words).not.toContain("fills {item");
    expect(words).toContain("Fills in the item's name, time and place");
    // The stored keys stay as they are.
    expect(page).toContain('name="zone_main"');
  });

  it("names the zones in the composer's Preview, the player's title too", () => {
    const state = { level: "info", placement: "auto", icon: "info" } as unknown as ComposerState;
    const preview: Preview = {
      title: "Food is here",
      body: "",
      regions: ["hero"],
      line: null,
      push: null,
      discord: null,
      zones: ["main", "entrance"],
    };
    const page = String(previewView(preview, state, "main", zoneName));
    const words = said(page);
    expect(words).toContain("on Main hall.");
    expect(words).toContain("2 zones (Main hall, Entrance)");
    expect(page).toContain('title="Preview of Main hall"');
    expect(words).not.toMatch(/\b(main|entrance)\b/);
    // The player still loads the zone by its key.
    expect(page).toContain('src="/screen/zones/main"');
  });

  it("names a moment's place on On air and says why it waits", () => {
    const m: MomentView = {
      id: "m_1",
      class: "spotlight",
      rank: 1,
      template: "message",
      title: "Pizza is here",
      origin: "crew",
      who: "Alex",
      zones: ["main"],
      left: [],
      in_card: [],
      expires_at: "2026-03-14T18:04:12Z",
      starts_at: "2026-03-14T17:59:00Z",
      patience_seconds: 120,
      placements: [{ zone_key: "main", state: "placed", role: "hero" }],
    };
    const waiting = {
      ...m,
      id: "m_2",
      placements: [{ zone_key: "main", state: "unplaced", role: null }],
    };
    const page = said(
      onAirView({
        moments: [m, waiting],
        zones: ["main"],
        zoneName,
        now: new Date("2026-03-14T18:00:00Z"),
        canTake: true,
        canAnnounce: true,
        canEmergency: true,
        allClearSeconds: 60,
        archived: false,
        scenes: html``,
        stories: html``,
      }),
    );
    expect(page).toContain("Main spot");
    expect(page).not.toMatch(/\bhero\b/);
    expect(page).toContain("Waiting for a free spot");
    expect(page).not.toContain("region of its chain");
  });

  it("writes History's region, zone and source in words", () => {
    const page = said(
      historyView({
        rows: [
          {
            seq: 1,
            at: "2026-03-14T18:00:00Z",
            zone_key: null,
            action: "started",
            moment_id: "m_1",
            class: "spotlight",
            origin: "crew",
            title: "Pizza is here",
            region: "hero",
            why: "Demo CI · spotlight",
            displaced: null,
            outcome: null,
            actor_name: "Demo CI",
          },
        ],
        zones: ["main"],
        zoneName,
        filter: {},
        timeZone: "UTC",
        more: null,
      }),
    );
    expect(page).toContain("Main spot");
    expect(page).toContain("Every zone");
    expect(page).toContain("Demo CI · Crew spotlight");
    expect(page).not.toMatch(/\bhero\b|\ball\b|· spotlight/);
  });

  it("dates the scene chart in the event's style and names the zones in the chart and the editor", () => {
    const peak = PRESETS.find((s) => s.key === "peak");
    if (peak === undefined) throw new Error("no Peak preset");
    const page = String(
      scenesPageView({
        scenes: PRESETS,
        revision: 0,
        zones: ["main", "entrance"],
        now: [],
        crew: null,
        days: [{ date: "2026-12-28", bands: [{ from: "00:00", to: "24:00", scene: "daytime" }] }],
        chartZone: "main",
        edit: peak,
        canWrite: true,
        canTake: true,
        timeZone: "UTC",
        zoneName,
      }),
    );
    const words = said(page);
    expect(words).toContain("Mon 28 Dec");
    expect(words).not.toContain("2026-12-28");
    expect(page).toMatch(/aria-label="Bars for"[^]*?aria-current="true">Main hall</);
    expect(words).toContain("Layout in Main hall");
    expect(words).toContain("Layout in Entrance");
    expect(page).toMatch(/name="zone"\s+value="main"\s*\/><span>Main hall</);
    expect(words).not.toContain("outside signal");
    // Peak now keeps its natural width on a desk (the phone's full width is CSS).
    expect(page).not.toMatch(/lanstage-button--block"[^>]*>\s*Peak now/);
  });

  it("logs a sound by the cue's name and the reason in words, no codes", () => {
    const page = said(
      logView({
        rows: [
          {
            at: new Date("2026-03-14T18:00:00Z"),
            zone_key: "main",
            cue: "announce.attention",
            sound: null,
            outcome: "missed",
            reason: "no_sound_screen",
            detail: null,
            source: null,
          },
        ],
        zones: [{ zone_key: "main", name: "Main hall" }],
        query: {},
        time: () => "18:00",
        title: (id) => id,
      }),
    );
    expect(page).toContain("Announcement");
    expect(page).toContain("The zone has no sound screen");
    expect(page).not.toContain("announce.attention");
    expect(page).not.toContain("no_sound_screen");
  });

  it("shows a cue without its code, and the default pack as a plain note", () => {
    const seed = BUILTIN_CUES.find((c) => c.name === "tournament.start");
    if (seed === undefined) throw new Error("no tournament.start");
    const cue = { ...seed, revision: 0 };
    const editor = said(
      cueEditor({
        cue,
        library: [],
        settings: DEFAULT_SOUND_SETTINGS,
        zones: [{ key: "main", name: "Main hall" }],
        canTake: true,
      }),
    );
    expect(editor).not.toContain("tournament.start");
    const pack = String(packCard({ cue, title: (id) => id }));
    expect(pack).toContain("Same as the default pack.");
    expect(pack).not.toContain("lanstage-card");
  });
});
