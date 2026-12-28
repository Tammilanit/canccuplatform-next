/**
 * The organiser pages fixed after the step 4 checkpoint (#624), as a browser uses them: Priorities
 * reordered by drag and drop without rank numbers (mockup 08), the built-in rules with chips and a
 * slider, History that turns into cards on a phone (mockup 09), and the crew spotlight's photo
 * picker and hub QR switch (mockup 04).
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { DATABASE_URL, freshDatabase } from "./helpers.js";
import { appWorld, json } from "./app.js";
import { innerWordProblems } from "@lanstage/ui";
import type { AppWorld } from "./app.js";

/** A form post with repeated fields, as a browser sends ticked boxes. */
function post(w: AppWorld, who: string, url: string, fields: [string, string][]) {
  return w.app.inject({
    method: "POST",
    url,
    headers: {
      host: "demo.test",
      cookie: `lanstage_session=${who}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    payload: new URLSearchParams(fields).toString(),
  });
}

describe.skipIf(!DATABASE_URL)("the organiser pages", () => {
  let pool: pg.Pool | undefined;
  let w: AppWorld;
  beforeEach(async () => {
    if (pool !== undefined) {
      await w.app.close();
      await pool.end();
    }
    pool = await freshDatabase();
    w = await appWorld(pool);
    await w.tx("demo", (c) =>
      c.query(`INSERT INTO moments_zones (zone_key) VALUES ('main'), ('stage')`),
    );
  });
  afterAll(async () => {
    await w.app.close();
    await pool?.end();
  });

  it("orders the classes by their handles, without rank numbers, Emergency locked at the top", async () => {
    const page = (await w.call("admin", "GET", "/priorities")).body;
    const order = page.slice(page.indexOf("data-order>"), page.indexOf("</ol>"));
    expect(order).toContain("locked at the top");
    expect(order).not.toMatch(/lanstage-num|>100<|>90</);
    // Every class but the emergency has a handle, for a pointer, a finger or the arrow keys.
    // Nothing fills the stream class yet (the Cast track): its row is left out (#1672).
    expect(order.match(/data-order-handle/g)).toHaveLength(8);
    expect(order).not.toContain("Stream");
    expect(innerWordProblems(page)).toEqual([]);
    expect(order.indexOf("Emergency")).toBeLessThan(order.indexOf("data-order-handle"));
    expect(page).toContain('aria-describedby="order-help"');
    expect(page).toContain(
      "Drag a row by its handle to change the order. With a keyboard, use the arrow keys.",
    );
    expect(page).toContain("Drop after: a moment still waiting that long is dropped");
    // Without the script the arrows still move a class, as a draft of the order; Announcement
    // is the first row under the emergency now, so it has no Up.
    expect(order).toMatch(/<noscript\s*>/);
    expect(order).not.toContain("Move Announcement up");
    expect(order).toContain("Move Crew spotlight up");
    // The stored order keeps the stream in its place, in the form and in a move's draft.
    expect(page).toMatch(
      /name="order"\s+data-order-input\s+value="emergency,stream,announcement,spotlight,/,
    );
    expect(page).toContain(
      "order=emergency,stream,spotlight,announcement,finals,storyboard,tournament,hot_game,reactions,ticker",
    );
    const reader = (await w.call("reader", "GET", "/priorities")).body;
    expect(reader).not.toContain("data-order-handle");
  });

  it("draws a rule's regions and zones as chips and its seconds as a slider, and saves them", async () => {
    const page = (await w.call("admin", "GET", "/priorities")).body;
    const standings = page.slice(page.indexOf('action="/moments/rules/standings"'));
    const form = standings.slice(0, standings.indexOf("</form>"));
    expect(form).toMatch(/type="checkbox"\s+name="regions"\s+value="hero"\s+checked/);
    expect(form).toMatch(/type="checkbox"\s+name="regions"\s+value="ticker"\s*\/>/);
    expect(form).toMatch(/type="checkbox"\s+name="zones"\s+value="stage"\s*\/>/);
    expect(form).toMatch(
      /type="range"\s+name="ttl_seconds"\s+min="5"\s+max="600"\s+step="5"\s+value="120"/,
    );
    expect(form).toContain("2 min");
    // When it fires, in words, never the event's name (#1697).
    expect(form).toContain("When the standings change");
    expect(form).not.toContain("tournament.leaderboard");
    expect(form).toMatch(/<select class="lanstage-input" name="cue"/);
    expect(form).toContain('<option value="">No cue</option>');
    const saved = await post(w, "admin", "/rules/standings", [
      ["revision", "0"],
      ["template", "leaderboard"],
      ["enabled", "true"],
      ["class", "tournament"],
      ["regions", "hero"],
      ["regions", "ticker"],
      ["ttl_seconds", "90"],
      ["zones", "stage"],
      ["cue", "tournament.start"],
    ]);
    expect(saved.headers.location).toContain("done=Rule%20saved");
    const rules = json(await w.call("admin", "GET", "/api/moments/rules")).rules as {
      rule_id: string;
    }[];
    expect(rules.find((r) => r.rule_id === "standings")).toMatchObject({
      regions: ["hero", "ticker"],
      zones: ["stage"],
      ttl_seconds: 90,
      cue: "tournament.start",
    });
  });

  it("offers a rule the unfilled stream class only when the rule already has it (#1672)", async () => {
    const select = (page: string, id: string) => {
      const from = page.slice(page.indexOf(`action="/moments/rules/${id}"`));
      const form = from.slice(0, from.indexOf("</form>"));
      const at = form.indexOf('name="class"');
      return form.slice(at, form.indexOf("</select>", at));
    };
    const before = select((await w.call("admin", "GET", "/priorities")).body, "standings");
    expect(before).toContain('<option value="tournament"');
    expect(before).not.toContain('<option value="stream"');
    const saved = await post(w, "admin", "/rules/standings", [
      ["revision", "0"],
      ["template", "leaderboard"],
      ["enabled", "true"],
      ["class", "stream"],
      ["regions", "hero"],
      ["ttl_seconds", "120"],
    ]);
    expect(saved.headers.location).toContain("done=Rule%20saved");
    const page = (await w.call("admin", "GET", "/priorities")).body;
    expect(select(page, "standings")).toMatch(/<option value="stream"\s+selected>Stream</);
    expect(select(page, "pizza")).not.toContain('<option value="stream"');
  });

  it("sets the pizza rule's minutes past the estimate on its own row only (#1485)", async () => {
    const page = (await w.call("admin", "GET", "/priorities")).body;
    const row = (id: string) => {
      const from = page.slice(page.indexOf(`action="/moments/rules/${id}"`));
      return from.slice(0, from.indexOf("</form>"));
    };
    expect(row("pizza")).toMatch(/name="late_minutes"[^>]*value="15"/);
    expect(row("pizza")).toContain("after its estimate");
    expect(row("standings")).not.toContain("late_minutes");
    const saved = await post(w, "admin", "/rules/pizza", [
      ["revision", "0"],
      ["template", "pizza_placed"],
      ["enabled", "true"],
      ["class", "announcement"],
      ["regions", "hero"],
      ["ttl_seconds", "300"],
      ["cue", "pizza.placed"],
      ["late_minutes", "25"],
    ]);
    expect(saved.headers.location).toContain("done=Rule%20saved");
    const rules = json(await w.call("admin", "GET", "/api/moments/rules")).rules as {
      rule_id: string;
    }[];
    expect(rules.find((r) => r.rule_id === "pizza")).toMatchObject({ late_minutes: 25 });
  });

  it("labels each History cell, so a phone shows a row as a card", async () => {
    await w.call("crew", "POST", "/api/moments/spotlight", { show: "message", title: "Hello" });
    const page = (await w.call("reader", "GET", "/history")).body;
    expect(page).toContain('class="lanstage-table moments-history"');
    // Its phone layout is in the organiser pages' own stylesheet.
    expect(page).toContain('href="/moments/static/organiser.css"');
    for (const label of ["Time", "Zone", "Region", "Why", "Displaced", "Ended or outcome"])
      expect(page).toContain(`data-label="${label}"`);
  });

  it("lets the crew pick a photo by its thumbnail and switch on the hub's QR", async () => {
    const empty = (await w.call("crew", "GET", "/spotlight")).body;
    expect(empty).toContain("No images yet");
    w.images.push(
      {
        id: "as_poster",
        title: "Poster",
        url: "/api/screen/files/abc.png",
        type: "image/png",
        body: Buffer.from("png bytes"),
      },
      {
        id: "as_team",
        title: "Team photo",
        url: "/api/screen/files/def.jpg",
        type: "image/jpeg",
        body: Buffer.from("jpeg bytes"),
      },
    );
    const page = (await w.call("crew", "GET", "/spotlight")).body;
    expect(page).toContain('type="radio" name="photo_asset" value="as_poster"');
    expect(page).toContain('src="/moments/spotlight/images/as_poster"');
    expect(page).toContain('alt="Team photo"');
    expect(page).toContain('type="checkbox" name="hub_qr" value="yes"');
    expect(page).not.toContain('name="photo_url"');
    expect(page).not.toContain('name="qr_path"');
    const thumb = await w.call("crew", "GET", "/spotlight/images/as_team");
    expect(thumb.statusCode).toBe(200);
    expect(thumb.headers["content-type"]).toBe("image/jpeg");
    expect(thumb.body).toBe("jpeg bytes");
    expect((await w.call("crew", "GET", "/spotlight/images/as_none")).statusCode).toBe(404);
    expect((await w.call("reader", "GET", "/spotlight/images/as_team")).statusCode).not.toBe(200);
    const go = await post(w, "crew", "/spotlight", [
      ["idempotency_key", "form-key-photo"],
      ["show", "photo"],
      ["photo_asset", "as_team"],
      ["hub_qr", "yes"],
      ["duration_seconds", "300"],
    ]);
    expect(go.headers.location).toBe("/moments/on-air?done=Spotlight%20on%20air.");
    const content = (w.events("demo")[0]?.data.override as { content: Record<string, unknown> })
      .content;
    expect(content).toMatchObject({ url: "/api/screen/files/def.jpg", from_crew: true });
    expect(content.qr).toMatchObject({
      url: "https://demo.test/notify/",
      label: "Scan for the hub",
    });
  });

  it("refuses a photo that is not one of the event's images", async () => {
    const go = await post(w, "crew", "/spotlight", [
      ["idempotency_key", "form-key-nophoto"],
      ["show", "photo"],
      ["photo_asset", "as_gone"],
    ]);
    expect(decodeURIComponent(String(go.headers.location))).toContain("Pick one of the photos");
    expect(w.events("demo")).toHaveLength(0);
  });
});
