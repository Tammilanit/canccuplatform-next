import { createServer } from "node:http";
import { tourneyMoved } from "../src/compose/sources-tourney.js";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ServiceIdentity } from "@lanstage/kit";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { httpSources } from "../src/compose/sources.js";
import { laterOf } from "../src/compose/agenda-rows.js";
import type { AgendaItem } from "../src/compose/widgets.js";

const KEY = "sources-test-service-key-0123456789";
const screen = new ServiceIdentity({ module: "screen", key: KEY });
// Each called module checks the header against its own name, as the kit does there.
const audience = (module: string) => new ServiceIdentity({ module, key: KEY });

/** An hour of the bot's week for the screens (contracts/bot.md, For the screens; #987). */
const HOUR_ROW = { hour: "2026-01-01T11:00:00Z", online: 9, in_voice: 2, messages: null, player_hours: 2.5, top_game: "Rocket Game" }; // prettier-ignore

describe("the sources' reads", () => {
  let server: Server;
  let base: string;
  const seen: { host: string | undefined; path: string | undefined; caller: string | null }[] = [];
  const warnings: unknown[] = [];
  // The agenda's version and whether its whole read fails, as a test sets them.
  let agendaVersion = 1;
  let itemsFail = false;
  // Entries that are not items, which the agenda's read must skip, as a test sets them.
  let itemsJunk: unknown[] = [];
  // Whether the tournament's screen read fails, as a test sets it.
  let tourneyFail = false;
  const allItems = [
    { id: "i1", title: "Semis", starts_at: "2026-03-14T19:30:00Z", visibility: "public", status: "scheduled" },
    { id: "i2", title: "Final", starts_at: "2026-03-14T21:15:00Z", visibility: "public", status: "scheduled", location: "Stage", zone: "main hall" },
  ]; // prettier-ignore

  beforeAll(async () => {
    server = createServer((request, response) => {
      const header = request.headers["x-lanstage-service"];
      const module =
        /^\/internal\/(agenda|theming|notify|bot|tournament)\//.exec(request.url ?? "")?.[1] ??
        "tenants";
      let caller: string | null;
      try {
        caller = audience(module).verify(typeof header === "string" ? header : null);
      } catch {
        caller = null;
      }
      seen.push({ host: request.headers.host, path: request.url, caller });
      const json = (status: number, body: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(body));
      };
      if (request.url?.startsWith("/api/agenda/now")) {
        json(403, { error: { code: "info_pages_closed", message: "no" } });
      } else if (request.url?.startsWith("/internal/agenda/now?tenant_id=closed")) {
        json(403, { error: { code: "service_forbidden", message: "no" } });
      } else if (request.url?.startsWith("/internal/agenda/now")) {
        json(200, {
          time: "t",
          agenda_version: agendaVersion,
          current: [],
          next: [{ id: "i1", starts_at: "2026-03-14T19:30:00Z" }],
        });
      } else if (request.url?.startsWith("/internal/agenda/items")) {
        if (itemsFail) json(500, { error: { code: "internal", message: "no" } });
        else json(200, { agenda_version: agendaVersion, items: [...itemsJunk, ...allItems] });
      } else if (request.url?.startsWith("/internal/tenants/venue-info")) {
        json(200, { house_rules: "", wifi: [{ ssid: "guest" }], floor_plan: null });
      } else if (request.url?.startsWith("/internal/notify/check-in/code")) {
        json(200, {
          purpose: "arrival",
          code: "abcdefghijklmnopqrstuv",
          url: "/notify/check-in?p=arrival&c=abcdefghijklmnopqrstuv",
          valid_until: "2026-01-01T12:01:00Z",
          rotates_at: "2026-01-01T12:00:30Z",
        });
      } else if (request.url?.startsWith("/internal/bot/presence/playing?tenant_id=broken")) {
        json(200, { available: true, as_of: null, games: [{ game_id: "g1", name: "Demo Arena" }] }); // prettier-ignore
      } else if (request.url?.startsWith("/internal/bot/presence/playing?tenant_id=bad-app")) {
        json(200, { available: true, as_of: null, games: [{ game_id: null, application_id: 700, name: "Demo Arena", player_count: 2 }] }); // prettier-ignore
      } else if (request.url?.startsWith("/internal/bot/presence/playing")) {
        json(200, { available: true, as_of: null, games: [{ game_id: null, name: null, player_count: 4 }] }); // prettier-ignore
      } else if (request.url?.startsWith("/internal/bot/stats/games?tenant_id=broken")) {
        json(200, { since: null, window_hours: 96, games: [{ game_id: "g1", name: "Demo Arena" }], others_hours: 0 }); // prettier-ignore
      } else if (request.url?.startsWith("/internal/bot/stats/games?tenant_id=bad-peak")) {
        json(200, { since: null, window_hours: 96, games: [{ game_id: "g1", name: "Demo Arena", player_hours: 1, peak_players: -1, previous_rank: null }], others_hours: 0 }); // prettier-ignore
      } else if (request.url?.startsWith("/internal/bot/stats/games?tenant_id=defaulted")) {
        json(200, { window_hours: 96, window_defaulted: true, games: [], others_hours: 0 }); // prettier-ignore
      } else if (request.url?.startsWith("/internal/bot/stats/games?tenant_id=bad-flag")) {
        json(200, { since: null, window_hours: 96, window_defaulted: "no", games: [], others_hours: 0 }); // prettier-ignore
      } else if (request.url?.startsWith("/internal/bot/stats/games?tenant_id=no-since")) {
        json(200, { window_hours: 96, window_defaulted: false, games: [], others_hours: 0 }); // prettier-ignore
      } else if (request.url?.startsWith("/internal/bot/stats/games?tenant_id=bad-total")) {
        json(200, { since: null, window_hours: 96, games: [], others_hours: 0, total_hours: "12" }); // prettier-ignore
      } else if (request.url?.startsWith("/internal/bot/stats/games")) {
        json(200, { since: "2026-01-01T10:00:00Z", window_hours: 96, games: [{ game_id: null, application_id: "900", name: "Rocket Game", player_hours: 2.5, peak_players: 6, previous_rank: 1 }], others_hours: 0.5, total_hours: 14.25, hours: [HOUR_ROW, { ...HOUR_ROW, player_hours: "2" }] }); // prettier-ignore
      } else if (request.url?.startsWith("/internal/bot/presence/voice")) {
        json(200, { available: false, as_of: null, channels: [] });
      } else if (request.url?.startsWith("/internal/tournament/screen")) {
        if (tourneyFail) json(500, { error: { code: "internal", message: "no" } });
        else json(200, { phase: { kind: "lobby" }, bracket: null, leaderboard: null, progress: null, finalists: null, changes_at: null }); // prettier-ignore
      } else if (request.url?.startsWith("/internal/theming/current")) {
        json(200, { revision: 3, tokens_css_url: "/t.css", css_url: null, logo_url: null });
      } else {
        json(404, { error: { code: "not_found", message: "no" } });
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const sources = () =>
    httpSources({ agenda: base, tenants: base, theming: base, notify: base, bot: base }, screen, {
      warn: (...args: unknown[]) => warnings.push(args),
    });

  it("reads the current theme as a module, signed for theming, so no info-page mode refuses it", async () => {
    const theme = await sources().theme("alpha");
    expect(theme?.revision).toBe(3);
    expect(seen.at(-1)).toMatchObject({
      path: "/internal/theming/current?tenant_id=alpha",
      caller: "screen",
    });
  });

  it("reads now and next as a module, signed for the agenda, so no info-page mode refuses it", async () => {
    const now = await sources().agendaNow("alpha", "main hall");
    expect(now?.current).toEqual([]);
    expect(now?.next).toEqual([{ id: "i1", starts_at: "2026-03-14T19:30:00Z" }]);
    expect(seen.at(-2)).toMatchObject({
      path: "/internal/agenda/now?tenant_id=alpha&zone=main%20hall",
      caller: "screen",
    });
  });

  it("takes `later` from the whole agenda, read as a module, signed for the agenda", async () => {
    const now = await sources().agendaNow("alpha", "main hall");
    expect(now?.later?.map((i) => [i.id, i.location])).toEqual([["i2", "Stage"]]);
    expect(seen.at(-1)).toMatchObject({
      path: "/internal/agenda/items?tenant_id=alpha",
      caller: "screen",
    });
  });

  it("reads the whole agenda again only when now and next's `agenda_version` moves", async () => {
    const one = sources();
    const reads = () => seen.filter((s) => s.path?.startsWith("/internal/agenda/items")).length;
    const before = reads();
    await Promise.all([one.agendaNow("alpha", "main hall"), one.agendaNow("alpha", "café")]);
    await one.agendaNow("alpha", "main hall");
    expect(reads()).toBe(before + 1);
    agendaVersion = 2;
    await one.agendaNow("alpha", "main hall");
    expect(reads()).toBe(before + 2);
    agendaVersion = 1;
  });

  it("shows now and next without `later` when the whole agenda fails, and reads it again next time", async () => {
    const one = sources();
    itemsFail = true;
    const now = await one.agendaNow("alpha", "main hall");
    expect(now?.next).toHaveLength(1);
    expect(now?.later).toEqual([]);
    itemsFail = false;
    expect((await one.agendaNow("alpha", "main hall"))?.later).toHaveLength(1);
  });

  it("skips entries of the whole agenda that are not items, and keeps no failure for the version", async () => {
    const one = sources();
    itemsJunk = [null, "i9", 7, ["i8"]];
    const zones = await Promise.all([
      one.agendaNow("alpha", "main hall"),
      one.agendaNow("alpha", "café"),
    ]);
    expect(zones.map((now) => now?.later?.map((i) => i.id))).toEqual([["i2"], []]);
    // The same version again: the kept read still answers, it did not reject.
    expect((await one.agendaNow("alpha", "main hall"))?.later?.map((i) => i.id)).toEqual(["i2"]);
    itemsJunk = [];
  });

  it("reads the venue info as a module, signed for tenants", async () => {
    const venue = await sources().venueInfo("alpha");
    expect(venue?.wifi).toEqual([{ ssid: "guest" }]);
    expect(seen.at(-1)).toMatchObject({
      path: "/internal/tenants/venue-info?tenant_id=alpha",
      caller: "screen",
    });
  });

  it("reads the check-in code as a module, signed for notify", async () => {
    const code = await sources().checkinCode("alpha", "arrival");
    expect(code).toMatchObject({ purpose: "arrival", rotates_at: "2026-01-01T12:00:30Z" });
    expect(seen.at(-1)).toMatchObject({
      path: "/internal/notify/check-in/code?tenant_id=alpha&purpose=arrival",
      caller: "screen",
    });
  });

  it("reads the bot's counts as a module, signed for the bot", async () => {
    const playing = await sources().botPlaying("alpha");
    expect(playing?.games).toEqual([{ game_id: null, name: null, player_count: 4 }]);
    expect(seen.at(-1)).toMatchObject({
      // Screen lists twelve games: the bot counts the people of the rest once each (#1386).
      path: "/internal/bot/presence/playing?tenant_id=alpha&listed=12",
      caller: "screen",
    });
    expect(await sources().botVoice("alpha")).toEqual({ available: false, as_of: null, channels: [] }); // prettier-ignore
    expect(seen.at(-1)).toMatchObject({ path: "/internal/bot/presence/voice?tenant_id=alpha", caller: "screen" }); // prettier-ignore
  });

  it("reads the top games as a module and refuses a game with no hours", async () => {
    const hours = await sources().botGameHours("alpha");
    expect(hours).toMatchObject({ since: "2026-01-01T10:00:00Z", window_hours: 96, others_hours: 0.5, total_hours: 14.25 }); // prettier-ignore
    expect(hours?.games[0]).toMatchObject({ name: "Rocket Game", player_hours: 2.5, previous_rank: 1 }); // prettier-ignore
    expect(seen.at(-1)).toMatchObject({ path: "/internal/bot/stats/games?tenant_id=alpha", caller: "screen" }); // prettier-ignore
    expect(await sources().botGameHours("broken")).toBeNull();
    expect(await sources().botGameHours("bad-peak")).toBeNull();
    // The week by the hour keeps its well-formed hours only: the top games beside it stay (#987).
    expect(hours?.games[0]?.peak_players).toBe(6);
    expect(hours?.hours).toEqual([HOUR_ROW]);
    // A total that is no number of hours would mark a milestone of NaN (#960).
    expect(await sources().botGameHours("bad-total")).toBeNull();
    // A defaulted window has no reset to say (#990); only then may `since` be absent.
    expect(await sources().botGameHours("defaulted")).toMatchObject({ window_defaulted: true });
    expect(await sources().botGameHours("bad-flag")).toBeNull();
    expect(await sources().botGameHours("no-since")).toBeNull();
  });

  it("refuses a playing answer with an entry that is no count", async () => {
    expect(await sources().botPlaying("broken")).toBeNull();
    // A Discord-detected game is keyed by its application id (#916): one that is no id is refused.
    expect(await sources().botPlaying("bad-app")).toBeNull();
  });

  it("keeps the tournament's last good answer for a short time, so a slow read keeps the phase", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-03-14T19:00:00Z") });
    try {
      const s = httpSources({ agenda: base, tenants: base, theming: base, notify: base, bot: base, tournament: base }, screen); // prettier-ignore
      tourneyFail = false;
      expect((await s.tournamentScreen?.("demo"))?.phase).toEqual({ kind: "lobby" });
      tourneyFail = true;
      // A tournament event each time, so the build reads again (only on catch-up, #1493).
      vi.setSystemTime(new Date("2026-03-14T19:00:25Z"));
      tourneyMoved("demo");
      expect((await s.tournamentScreen?.("demo"))?.phase).toEqual({ kind: "lobby" });
      // Another event never gets it.
      expect(await s.tournamentScreen?.("other")).toBeNull();
      // 30 s from the first failed read, not from the good one.
      vi.setSystemTime(new Date("2026-03-14T19:00:55Z"));
      tourneyMoved("demo");
      expect((await s.tournamentScreen?.("demo"))?.phase).toEqual({ kind: "lobby" });
      vi.setSystemTime(new Date("2026-03-14T19:00:56Z"));
      tourneyMoved("demo");
      expect(await s.tournamentScreen?.("demo")).toBeNull();
    } finally {
      tourneyFail = false;
      vi.useRealTimers();
    }
  });

  it("answers null on a refusal and says so in the log", async () => {
    const before = warnings.length;
    expect(await sources().agendaNow("closed", "main")).toBeNull();
    expect(warnings.length).toBeGreaterThan(before);
  });

  it("answers null when the module is unreachable", async () => {
    const down = httpSources(
      { agenda: "http://127.0.0.1:1", tenants: base, theming: base, notify: base, bot: base },
      screen,
    );
    expect(await down.agendaNow("alpha", "main")).toBeNull();
  });
});

describe("the items after next", () => {
  const item = (id: string, starts: string, over: Partial<AgendaItem> = {}): AgendaItem => ({
    id,
    title: id,
    kind: "talk",
    starts_at: `2026-03-14T${starts}:00Z`,
    ends_at: null,
    delay_minutes: 0,
    location: null,
    visibility: "public",
    status: "scheduled",
    ...over,
  });
  const next = [item("next", "19:00")];

  it("keeps the zone's and the zone-less public, scheduled items after the next ones, in order", () => {
    const all = [
      item("late", "23:00"),
      item("crew", "20:00", { visibility: "crew" }),
      item("members", "20:05", { visibility: "attendees" }),
      item("cancelled", "20:10", { status: "cancelled" }),
      item("other-zone", "20:15", { zone: "café" }),
      item("before", "18:00"),
      item("next", "19:00"),
      item("ours", "21:00", { zone: "main" }),
      item("anywhere", "22:00"),
    ];
    expect(laterOf(all, next, "main").map((i) => i.id)).toEqual(["ours", "anywhere"]);
  });

  it("starts after the last of several next items, and is empty while nothing is next", () => {
    const all = [item("a", "19:00"), item("b", "19:30"), item("c", "20:00")];
    expect(laterOf(all, [item("a", "19:00"), item("b", "19:30")], "main").map((i) => i.id)).toEqual(
      ["c"],
    );
    expect(laterOf(all, [], "main")).toEqual([]);
  });
});
