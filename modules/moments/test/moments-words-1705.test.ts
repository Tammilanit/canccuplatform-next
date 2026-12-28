/**
 * The leftovers of #1615 on the Moments pages (#1705): History's filters, actions and Why column
 * in words, and the storyboard triggers' scene, count and item by name, not key.
 */
import { describe, expect, it } from "vitest";
import { innerWordProblems } from "@lanstage/ui";
import type { HistoryRow } from "../src/history.js";
import { ACTIONS } from "../src/history.js";
import { ACTION_WORDS, whyWords } from "../src/history-words.js";
import { historyView } from "../src/settings-views.js";
import { overviewCard } from "../src/story/builder-overview.js";
import { triggerText } from "../src/story/describe.js";
import { presetOf } from "../src/story/presets.js";
import type { Story } from "../src/story/model.js";
import { triggerChip } from "../src/story/words.js";

const row = (o: Partial<HistoryRow>): HistoryRow => ({
  seq: 1,
  at: "2026-12-28T18:00:00Z",
  zone_key: "main",
  action: "placed",
  moment_id: "mo_1",
  class: "tournament",
  origin: "rule",
  title: "Match called",
  region: "hero",
  why: "rule: tournament.match.called",
  displaced: null,
  outcome: null,
  actor_name: null,
  ...o,
});
const said = (h: unknown) =>
  String(h)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

describe("History in words", () => {
  const page = String(
    historyView({
      rows: [
        row({}),
        row({ seq: 2, action: "ended", outcome: "expired", why: "event: games.surge.started" }),
        row({ seq: 3, action: "round_started", why: "scene peak enters on main" }),
        row({ seq: 4, action: "stepped_down", why: "milestone: online 50", origin: "module" }),
        row({ seq: 5, action: "started", why: "module: tournament" }),
      ],
      zones: ["main"],
      zoneName: () => "Main hall",
      filter: {},
      timeZone: "UTC",
      more: null,
      sceneName: (k) => (k === "peak" ? "Peak" : k),
    }),
  );

  it("names the sources and the outcomes in the filters", () => {
    expect(page).toContain('<option value="rule" >Built-in rule</option>');
    expect(page).toContain('<option value="stepped_down" >Made room</option>');
    for (const a of ACTIONS) expect(ACTION_WORDS[a], a).toBeDefined();
  });

  it("says each row's action, why and how it ended in words", () => {
    const words = said(page);
    for (const w of [
      "On screen",
      "Built-in rule · A match is called",
      "Ended",
      "A game surges",
      "Its time was up",
      "Round played",
      "A zone enters Peak",
      "Made room",
      "People online reach 50",
      "From Tournament",
    ])
      expect(words, w).toContain(w);
    expect(words).not.toMatch(/tournament\.match|games\.surge|\bstepped_down\b|\bexpired\b/);
    expect(innerWordProblems(page)).toEqual([]);
  });

  it("keeps a why it does not know as it is", () => {
    expect(whyWords("held for at least 5 min")).toBe("held for at least 5 min");
    expect(whyWords("Demo Crew · spotlight")).toBe("Demo Crew · Crew spotlight");
    expect(whyWords("item: Opening (start)")).toBe("Run of show: Opening starts");
    expect(whyWords("clock: daily 18:00")).toBe("Every day at 18:00");
  });
});

describe("storyboard triggers by name", () => {
  const names = {
    scene: (k: string) => (k === "peak" ? "Peak" : k),
    item: (id: string) => (id === "ai_7" ? "Grand final" : id),
  };
  const base = presetOf("starting_soon");
  if (base === undefined) throw new Error("no Starting soon preset");
  const story: Story = {
    ...structuredClone(base),
    triggers: [
      { kind: "scene", scene_key: "peak", change: "enters" },
      { kind: "milestone", count: "checkins", at: 50 },
      { kind: "item", kinds: [], item_id: "ai_7", anchor: "start" },
    ],
  };

  it("says the scene, the count and the item by name on the chip and in its sentence", () => {
    expect(story.triggers.map((t) => triggerChip(t, names))).toEqual([
      "A zone enters Peak",
      "Check-ins reach 50",
      "Grand final starts",
    ]);
    expect(triggerText(story.triggers[0] ?? { kind: "take" }, names)).toBe(
      "When a zone enters the scene Peak",
    );
    expect(triggerChip({ kind: "milestone", count: "online", at: null })).toBe(
      "People online: a new peak",
    );
  });

  it("picks the scene, the count and the item by name in the builder", () => {
    const card = String(
      overviewCard(story, ["main"], (z) => z, {
        names,
        scenes: [
          ["quiet", "Quiet"],
          ["peak", "Peak"],
        ],
        items: [["ai_7", "Grand final"]],
      }),
    );
    expect(card).toMatch(/<select[^>]*name="t0_scene"[^]*?<option value="peak" selected>Peak</);
    expect(card).toMatch(/<option value="checkins" selected>Check-ins</);
    expect(card).toMatch(
      /<select[^>]*name="t2_item_id"[^]*?<option value="ai_7" selected>Grand final</,
    );
    expect(card).not.toMatch(/name="t0_scene"[^>]*type="text"|<input[^>]*name="t2_item_id"/);
  });
});
