/**
 * The Games pages as plan-hub-games and the pack's sheets 02–04 and 10 draw them (#1267): the
 * pictures of the art order, the hot card, a game's cover, "Players today", the foot's other games,
 * the follow's "How you hear it" and the states.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { withTenant } from "@lanstage/kit";
import { sweepArt } from "../src/art.js";
import { gameArt } from "../src/pages/pictures.js";
import {
  ARENA,
  DATABASE_URL,
  DELVERS,
  PILOTS,
  RACING,
  TRUNCATE,
  freshDatabase,
  picture,
  world,
} from "./helpers.js";
import type { World } from "./helpers.js";

const MIN = 60_000;
const DISCORD = "https://cdn.discordapp.com/app-icons";
const RHYTHM = "g_100000000000000008";

/** One element's markup: from `marker` to the end of its `</tag>`. */
function part(page: string, marker: string, tag = "section"): string {
  const start = page.indexOf(marker);
  if (start < 0) return "";
  return page.slice(start, page.indexOf(`</${tag}>`, start));
}
const rowOf = (page: string, id: string) => part(page, `data-game="${id}"`, "li");

describe.skipIf(!DATABASE_URL)("the Games pages as the plan draws them", () => {
  let pool: pg.Pool;
  let w: World;
  beforeAll(async () => {
    pool = await freshDatabase();
  });
  afterAll(async () => {
    await pool.end();
  });

  const get = async (who: string | null, url: string) => {
    const r = await w.call(who, "GET", url);
    return { status: r.statusCode, page: r.body.replaceAll("&#39;", "'") };
  };
  const post = (who: string, url: string, payload = "") =>
    w.app.inject({
      method: "POST",
      url,
      headers: {
        host: "demo.test",
        "content-type": "application/x-www-form-urlencoded",
        cookie: `lanstage_session=${who}`,
      },
      payload,
    });
  const minute = async (...games: [string, number][]) => {
    await w.counted(
      "demo",
      games.map(([name, players]) => ({ application_id: null, name, players })),
    );
    w.now = new Date(w.now.getTime() + MIN);
  };

  beforeEach(async () => {
    await pool.query(`${TRUNCATE}, games_list`);
    await pool.query("UPDATE games_list_state SET version = 0");
    w = await world(pool);
    await w.refresh();
    // The demo list's own hashes: Racing and Pilots with an icon and a cover, Tactical Arena with
    // only a small icon, Rhythm Rush with no art at all.
    const discord = (id: string, hash: string, size: number) =>
      `${DISCORD}/1000000000000000${id}/${hash}.png?size=${String(size)}`;
    w.art.set(discord("01", "racing_league_icon", 256), await picture(256, 256));
    w.art.set(discord("01", "racing_league_cover", 1024), await picture(960, 540));
    w.art.set(discord("02", "space_pilots_icon", 256), await picture(256, 256));
    w.art.set(discord("02", "space_pilots_cover", 1024), await picture(960, 540));
    w.art.set(discord("04", "tactical_arena_icon", 256), await picture(128, 128));
    await minute(
      ["Racing League", 3],
      ["Space Pilots", 1],
      ["Tactical Arena", 2],
      ["Rhythm Rush", 1],
    );
    await withTenant("demo", () => sweepArt(w.deps));
    w.played.set("demo", new Map([[RACING, 41 * 60]]));
  });

  it("every row carries the game's picture; a game with no art its generated art (#1590)", async () => {
    const { page } = await get("member", "/");
    expect(rowOf(page, RACING)).toMatch(/<img class="games-thumb" src="\/api\/games\/art\/icon_/);
    expect(rowOf(page, ARENA)).toMatch(/<img class="games-thumb" src="\/api\/games\/art\/icon_/);
    expect(rowOf(page, RHYTHM)).toContain(
      `<img class="games-thumb" src="${gameArt("Rhythm Rush")}"`,
    );
    expect(page).not.toContain("games-thumb--letters");
  });

  it("the hot card: the picture as its ground, the big count and the follow star", async () => {
    for (const n of [3, 5]) await minute(["Space Pilots", n]);
    const hot = part((await get("member", "/")).page, 'class="games-hot"');
    expect(hot).toMatch(/games-hot__ground" src="\/api\/games\/art\/cover_/);
    expect(hot).toContain("<b>5</b>");
    expect(hot).toContain(`action="/games/${PILOTS}/follow"`);
    expect(part((await get(null, "/")).page, 'class="games-hot"')).not.toContain("/follow");
  });

  it("only a small icon: the generated art, with the icon at its real size", async () => {
    const { page } = await get("member", `/${ARENA}`);
    const cover = part(page, 'class="games-cover"', "h1");
    expect(cover).toContain('games-cover__ground" src="data:image/svg+xml;base64,');
    expect(cover).toMatch(/games-cover__icon"[\s\S]*width="128"[\s\S]*height="128"/);
  });

  it("a game's cover: the name as the page's one h1, the hot badge, the count, peak and hours", async () => {
    for (const n of [3, 5]) await minute(["Space Pilots", n]);
    const pilots = (await get("member", `/${PILOTS}`)).page;
    expect(pilots.match(/<h1/g)).toHaveLength(1);
    expect(pilots).toMatch(/<h1 class="games-cover__name">Space Pilots<\/h1>/);
    expect(part(pilots, 'class="games-cover"', "h1")).toContain("Hot now");
    expect(pilots).toContain("peak 5");
    const racing = (await get("member", `/${RACING}`)).page;
    expect(racing).toContain("41 h played here");
    expect(racing).not.toContain("Hot now");
  });

  it("Players today: one bar per hour, the hour going on last, each its highest minute", async () => {
    const now = w.now;
    w.now = new Date(now.getTime() - 3 * 3600_000);
    await minute(["Racing League", 7]);
    w.now = now;
    const today = part((await get("member", `/${RACING}`)).page, 'class="games-card games-today"');
    expect(today.match(/<rect/g)).toHaveLength(12);
    expect(today.match(/games-today__now/g)).toHaveLength(1);
    expect(today).toMatch(/aria-label="[^"]*: (0, ){8}7, 0, 0, 3"/);
  });

  it("at the foot, the event's other games, most played first, never the game itself", async () => {
    const more = part((await get(null, `/${PILOTS}`)).page, 'class="games-card games-more-games"');
    const ids = [...more.matchAll(/href="\/games\/(g_[0-9]+)"/g)].map((m) => m[1]);
    expect(ids[0]).toBe(RACING);
    expect(ids).toContain(RHYTHM);
    expect(ids).not.toContain(PILOTS);
    expect(more).toContain("More games people play here");
  });

  it("the follow's confirmation says how the person hears it, and Done saves it in Notify", async () => {
    w.follows.set("u_member", new Set());
    await post("member", `/${DELVERS}/follow?q=dungeon`);
    const note = part(
      (await get("member", `/?followed=${DELVERS}`)).page,
      'class="games-followed"',
    );
    expect(note).toContain("You follow Dungeon Delvers");
    expect(note).toContain("How you hear it");
    expect(note).toMatch(/name="push" value="1" role="switch" checked/);
    expect(note).not.toMatch(/name="discord_dm" value="1" role="switch" checked/);
    const done = await post("member", `/${DELVERS}/hearing`, "sent=1&discord_dm=1");
    expect(done.statusCode).toBe(303);
    expect(done.headers.location).toBe("/games/");
    expect(w.hearing.get("u_member")).toEqual({ push: false, discord_dm: true });
    w.hearing.set("u_member", null);
    const refused = await post("member", `/${DELVERS}/hearing`, "sent=1&push=1");
    expect(refused.headers.location).toBe("/games/?hearing=failed");
    expect((await get("member", "/?hearing=failed")).page).toContain(
      "Couldn't save how you hear it",
    );
  });

  it("a follow whose 'How you hear it' Notify does not answer shows no switches, so Done saves nothing over the person's choice", async () => {
    w.follows.set("u_member", new Set());
    await post("member", `/${DELVERS}/follow?q=dungeon`);
    w.hearing.set("u_member", null);
    const note = part(
      (await get("member", `/?followed=${DELVERS}`)).page,
      'class="games-followed"',
    );
    expect(note).toContain("You follow Dungeon Delvers");
    expect(note).not.toContain('role="switch"');
    expect(note).not.toContain("/hearing");
    expect(note).toContain("How you hear it can't be shown right now");
    expect(note).toMatch(/<a class="lanstage-button[^"]*" href="\/games\/"\s*>Done<\/a/);
  });

  it("the states: the red '!', and 'Not listed here' under no other heading", async () => {
    const listed = (await get("member", `/g_${"9".repeat(18)}`)).page;
    expect(listed.match(/<h1/g)).toHaveLength(1);
    expect(listed).toMatch(/<h1>Not listed here<\/h1>/);
    w.deps.shotStates = true;
    expect((await get("member", "/?state=down")).page).toContain("games-state__mark--down");
  });
});
