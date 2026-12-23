/**
 * The Live data list (#1498, U5 C, E2, O8; the drawing the product owner accepted on 2026-12-22):
 * why a box is empty, one line per problem in plain words with a button to where it is fixed,
 * everything that works folded into one line, and what the event does not use.
 */
import { describe, expect, it } from "vitest";
import { liveData } from "../src/studio/live-data.js";
import type { LiveFacts } from "../src/studio/live-data.js";
import { liveDataCard } from "../src/studio/live-data-view.js";
import { translator } from "../src/studio/messages.js";
import type { ViewContext } from "../src/studio/views.js";

const t = translator("en");
// 19:47 in Helsinki.
const NOW = Date.parse("2026-12-05T17:47:00Z");
const MIN = 60_000;

const well = (o: Partial<LiveFacts> = {}): LiveFacts => ({
  nowMs: NOW,
  timeZone: "Europe/Helsinki",
  flags: { "screen.photos": true },
  bot: { presence: NOW - 12_000, voice: NOW - 12_000, online: 214, available: null, hours: 6 },
  agenda: [
    {
      id: "a1",
      title: "Warm-up",
      kind: "other",
      starts_at: "2026-12-05T18:00:00Z",
      ends_at: "2026-12-05T19:00:00Z",
      delay_minutes: 0,
      location: null,
      visibility: "public",
      status: "scheduled",
    },
  ],
  food: [],
  tourney: { answered: true, lateSince: null },
  photos: { count: 3, lastAt: Date.parse("2026-12-05T17:31:00Z") },
  slideshow: { playlists: 1, idle: [], playing: 2 },
  unread: new Set(),
  ...o,
});

const titles = (f: LiveFacts) => liveData(t, f).rows.map((r) => `${r.tone}: ${r.title}`);
const row = (f: LiveFacts, source: string) => liveData(t, f).rows.find((r) => r.source === source);

describe("the Live data list", () => {
  it("folds everything into what works while all is well", () => {
    const data = liveData(t, well());
    expect(data.rows).toEqual([]);
    expect(data.off).toEqual([]);
    expect(data.ok.map((r) => `${r.title}: ${r.meta}`)).toEqual([
      "Discord: 214 online, 12 s ago",
      "Activity graph: 6 hours counted",
      "Run of show: next: Warm-up 20:00",
      "Food orders: no open order",
      "Tournament: answering",
      "Photos: last one 19:31",
      "Slideshow: playing on 2 zones",
    ]);
  });

  it("says Discord is not connected while the bot never counted, with the button to connect it", () => {
    const f = well({ bot: { presence: null, voice: null, online: null, available: false, hours: 0 } }); // prettier-ignore
    const r = row(f, "discord");
    expect(r).toMatchObject({ tone: "down", title: "Discord is not connected" });
    expect(r?.meta).toBe(
      "Now playing, Right now, Voice rooms, Top games and Activity graph stay empty.",
    );
    expect(r?.fix).toEqual({
      href: "/bot/",
      right: "bot.connection.read",
      label: "Connect Discord",
    });
    // The graph has no line of its own while Discord's says why it is empty.
    expect(row(f, "graph")).toBeUndefined();
  });

  it("says the bot is not answering, or that its first count is coming", () => {
    const quiet = { presence: null, voice: null, online: null, hours: 0 };
    expect(row(well({ bot: { ...quiet, available: null } }), "discord")).toMatchObject({ tone: "down", title: "The Discord bot is not answering" }); // prettier-ignore
    expect(row(well({ bot: { ...quiet, available: true } }), "discord")).toMatchObject({ tone: "info", title: "Discord numbers start with the first count", meta: "Nothing to do." }); // prettier-ignore
  });

  it("says which boxes show old numbers and when they hide, while the counts are late", () => {
    const at = NOW - 7 * MIN;
    const r = row(well({ bot: { presence: at, voice: at, online: 214, available: null, hours: 6 } }), "discord"); // prettier-ignore
    expect(r).toMatchObject({ tone: "down", title: "The Discord numbers have stopped" });
    expect(r?.meta).toBe("Now playing, Right now, Voice rooms, Top games and Activity graph show the numbers from 19:40. They hide at 19:55."); // prettier-ignore
    expect(r?.fix?.label).toBe("Check the bot");
  });

  it("names only the late feed's boxes, and says since when they are hidden once gone", () => {
    const r = row(well({ bot: { presence: NOW - 10_000, voice: NOW - 40 * MIN, online: 214, available: null, hours: 6 } }), "discord"); // prettier-ignore
    expect(r?.meta).toBe("Voice rooms is hidden since 19:22.");
  });

  it("gives each feed its own line: one that sends nothing, one late beside one gone", () => {
    const quiet = row(well({ bot: { presence: NOW - 10_000, voice: null, online: 214, available: null, hours: 6 } }), "discord"); // prettier-ignore
    expect(quiet).toMatchObject({ tone: "down", title: "No voice count has come from Discord", meta: "Voice rooms stays empty." }); // prettier-ignore
    expect(liveData(t, well({ bot: { presence: NOW - 10_000, voice: null, online: 214, available: null, hours: 6 } })).ok.map((r) => r.source)).toContain("discord"); // prettier-ignore
    const mixed = liveData(t, well({ bot: { presence: NOW - 7 * MIN, voice: NOW - 40 * MIN, online: 214, available: null, hours: 6 } })); // prettier-ignore
    expect(
      mixed.rows.filter((r) => r.source === "discord").map((r) => `${r.title}: ${r.meta}`),
    ).toEqual([
      "Discord's presence counts have stopped: Now playing, Right now, Top games and Activity graph show the numbers from 19:40. They hide at 19:55.",
      "Discord's voice counts have stopped: Voice rooms is hidden since 19:22.",
    ]);
    expect(mixed.ok.map((r) => r.source)).not.toContain("discord");
  });

  it("counts the graph by the feeds that are on, and leaves it out with none", () => {
    const bot = { presence: null, voice: NOW - 5_000, online: null, available: null };
    const flags = { "screen.photos": true, "bot.presence": false };
    expect(row(well({ flags, bot: { ...bot, hours: 4 } }), "graph")).toBeUndefined();
    expect(liveData(t, well({ flags, bot: { ...bot, hours: 4 } })).ok.find((r) => r.source === "graph")?.meta).toBe("4 hours counted"); // prettier-ignore
    const none = liveData(t, well({ flags, bot: { ...bot, hours: null } }));
    expect([...none.rows, ...none.ok].map((r) => r.source)).not.toContain("graph");
  });

  it("says a part it could not read can't be checked right now, and nothing else of it", () => {
    const quiet = { presence: null, voice: null, online: null, available: null, hours: 0 };
    const data = liveData(t, well({ bot: quiet, tourney: null, food: [], photos: { count: 0, lastAt: null }, slideshow: { playlists: 0, idle: [], playing: 0 }, unread: new Set(["bot", "stored", "tournament"]) })); // prettier-ignore
    expect(data.rows.map((r) => `${r.tone}: ${r.title}: ${r.meta}`)).toEqual([
      "info: Discord: It can't be checked right now.",
      "info: Food orders: It can't be checked right now.",
      "info: Tournament: It can't be checked right now.",
      "info: Photos: It can't be checked right now.",
      "info: Slideshow: It can't be checked right now.",
    ]);
    expect(data.off).toEqual([]);
  });

  it("says how long a young activity graph still collects", () => {
    const bot = { presence: NOW - 5_000, voice: NOW - 5_000, online: 20, available: null };
    expect(row(well({ bot: { ...bot, hours: 2 } }), "graph")).toMatchObject({ tone: "late", title: "The activity graph is still collecting", meta: "Shows after 3 hours of counts. About 13 min to go." }); // prettier-ignore
    expect(row(well({ bot: { ...bot, hours: 1 } }), "graph")?.meta).toBe("Shows after 3 hours of counts. About 1 h 13 min to go."); // prettier-ignore
  });

  it("says the run of show has nothing coming up, or does not answer", () => {
    const empty = row(well({ agenda: [] }), "agenda");
    expect(empty).toMatchObject({ tone: "late", title: "Nothing is coming up on the run of show" });
    expect(empty?.fix).toEqual({ href: "/agenda/", right: "agenda.items.write", label: "Open Run of show" }); // prettier-ignore
    expect(row(well({ agenda: null }), "agenda")).toMatchObject({ tone: "down", title: "The run of show is not answering" }); // prettier-ignore
  });

  it("says the tournament has stopped answering, and whether its boxes still show its last answer", () => {
    const late = NOW - 2 * MIN;
    expect(row(well({ tourney: { answered: true, lateSince: late } }), "tournament")).toMatchObject({ tone: "down", title: "The tournament is not answering", meta: "Its boxes show what it said at 19:45." }); // prettier-ignore
    expect(row(well({ tourney: { answered: false, lateSince: late } }), "tournament")?.meta).toBe("Its boxes are empty. Its last answer came at 19:45."); // prettier-ignore
    expect(row(well({ tourney: { answered: false, lateSince: late } }), "tournament")?.fix).toEqual({ href: "/admin/health-view", right: "admin.health.read", label: "Open Health" }); // prettier-ignore
  });

  it("says photos and the slideshow start by themselves or need a playlist", () => {
    expect(row(well({ photos: { count: 0, lastAt: null } }), "photos")).toMatchObject({ tone: "info", title: "Photos start with the first photo", meta: "Nothing to do." }); // prettier-ignore
    const idle = row(well({ slideshow: { playlists: 2, idle: ["Main hall"], playing: 1 } }), "slideshow"); // prettier-ignore
    expect(idle).toMatchObject({ tone: "late", title: "The slideshow has nothing to play", meta: "No playlist is scheduled on Main hall." }); // prettier-ignore
    expect(idle?.fix).toEqual({ href: "/admin/screen/schedule", right: "screen.content.write", label: "Open Schedule" }); // prettier-ignore
  });

  it("lists what the event does not use, each with why", () => {
    const flags = { "bot.enabled": false, "tournament.enabled": false, "pizza.enabled": false };
    const data = liveData(t, well({ flags, slideshow: { playlists: 0, idle: [], playing: 0 } }));
    expect(data.off).toEqual([
      "Discord (switched off for this event)",
      "Food orders (switched off for this event)",
      "Tournament (switched off for this event)",
      "Photos (switched off for this event)",
      "Slideshow (no playlist yet)",
    ]);
    expect(data.rows).toEqual([]);
    expect(data.ok.map((r) => r.source)).toEqual(["agenda"]);
  });

  it("puts the broken first, then what needs time or a small thing, then what starts by itself", () => {
    const f = well({ agenda: [], photos: { count: 0, lastAt: null }, tourney: { answered: false, lateSince: NOW - MIN } }); // prettier-ignore
    expect(titles(f)).toEqual([
      "down: The tournament is not answering",
      "late: Nothing is coming up on the run of show",
      "info: Photos start with the first photo",
    ]);
  });
});

const ctx = (rights: string[]): ViewContext => ({
  t,
  rights: new Set(rights),
  nowMs: NOW,
  timeZone: "Europe/Helsinki",
  startUrl: null,
});

describe("the Live data card", () => {
  it("is one line that opens to each source while all is well", () => {
    const html = liveDataCard(ctx([]), liveData(t, well()), { live: true, sampleHref: null }).toString(); // prettier-ignore
    expect(html).toContain("<details");
    expect(html.replace(/\s+/g, " ")).toContain("Live data</b> · All 7 are coming in");
    expect(html).toContain("214 online, 12 s ago");
  });

  it("heads the problems with their count, the button only for who may fix it", () => {
    const f = well({ bot: { presence: NOW - 7 * MIN, voice: NOW - 7 * MIN, online: 214, available: null, hours: 6 }, flags: { "screen.photos": true, "tournament.enabled": false } }); // prettier-ignore
    const data = liveData(t, f);
    const crew = liveDataCard(ctx([]), data, { live: true, sampleHref: null }).toString();
    expect(crew).toContain("1 problem");
    expect(crew).toContain("The Discord numbers have stopped");
    expect(crew).not.toContain("Check the bot");
    expect(crew).toContain("4 others are coming in");
    expect(crew).toContain("Not used: Tournament (switched off for this event)");
    const admin = liveDataCard(ctx(["bot.connection.read"]), data, { live: true, sampleHref: null }).toString(); // prettier-ignore
    expect(admin).toContain('href="/bot/"');
    expect(admin).toContain("Check the bot");
  });

  it("is the setup checklist before the event, with the preview with sample data", () => {
    const f = well({ agenda: [], bot: { presence: null, voice: null, online: null, available: false, hours: 0 } }); // prettier-ignore
    const html = liveDataCard(ctx([]), liveData(t, f), { live: false, sampleHref: "/admin/screen/zones/main?sample=1" }).toString(); // prettier-ignore
    expect(html).toContain("2 to fix");
    expect(html).toContain('href="/admin/screen/zones/main?sample=1"');
    expect(html).toContain("Preview with sample data");
    expect(html).toContain("Never on a real screen.");
  });
});
