/**
 * Finals news in the main spot (#1723; contracts/moments.md, Built-in rules): the rules
 * `finals_open`, `finals_drawn` and `finals_decided` turn the bot's news into one Finals card per
 * season in the hero, timed by the Finals tab, and nothing else brings Finals there. One test per
 * row of the issue's table and per bullet, with the clock moved.
 */
import { afterEach, expect, it } from "vitest";
import { DATABASE_URL } from "./helpers.js";
import { tickLoop } from "../src/tick.js";
import { READ, REGISTER, finalsWorld, news } from "./finals-kit.js";
import type { FinalsWorld } from "./finals-kit.js";

const run = DATABASE_URL ? it : it.skip;
const T = "2027-01-08T18:00:00Z";
const plus = (minutes: number) => new Date(Date.parse(T) + minutes * 60_000).toISOString();

let fw: FinalsWorld | undefined;
afterEach(async () => {
  await fw?.pool.end();
  fw = undefined;
});
const started = (f: FinalsWorld) => f.overrides().filter((o) => o.type === "moments.override.started"); // prettier-ignore
/** A crew spotlight that holds the hero an hour. */
const spotlight = (f: FinalsWorld) =>
  f.w.tx("demo", (c) =>
    f.w.engine.request(
      c,
      { class: "spotlight", template: "spotlight", content: { title: "Crew" }, origin: "crew", rule_id: null, why: "crew", regions: ["hero"], ttl_seconds: 3600 }, // prettier-ignore
      f.w.now,
    ),
  );
const onAirFor = (o: Record<string, unknown> | undefined) =>
  (Date.parse(o?.expires_at as string) - Date.parse(o?.starts_at as string)) / 1000;

run("a new season opens for sign-up: how to join, in the hero alone, 3 minutes", async () => {
  fw = await finalsWorld(T);
  fw.read = REGISTER;
  await fw.deliver(news.opened(T));
  const [card] = started(fw);
  expect(card).toMatchObject({
    template: "finals_card",
    regions: ["hero"],
    content: { news: "open", season: "4" },
  });
  expect(onAirFor(card)).toBe(180);
  const [m] = await fw.running();
  expect(m?.rule_id).toBe("finals_open");
  await fw.later(170);
  expect((await fw.running())[0]?.end_reason).toBeNull();
  await fw.later(20);
  expect((await fw.running())[0]?.end_reason).toBe("expired");
});

run("the sign-up card's time is the Finals tab's", async () => {
  fw = await finalsWorld(T);
  fw.read = { ...READ, season: { id: "4", state: "register" }, screens: { ...READ.screens, signup_minutes: 5 } }; // prettier-ignore
  await fw.deliver(news.opened(T));
  expect(onAirFor(started(fw)[0])).toBe(300);
});

run("the teams are drawn: their own card, 3 minutes, in place of a sign-up card on air", async () => {
  fw = await finalsWorld(T);
  fw.read = REGISTER;
  await fw.deliver(news.opened(T));
  await fw.later(60);
  fw.read = READ;
  await fw.deliver(news.drawn(plus(1)));
  await fw.later(10); // airtime's gap between two hero holders
  // One card a season: news of another kind ends the card on air and starts its own, with its own
  // rule, time and cue (the start plays it), never the sign-up card's.
  const [open, drawn] = await fw.running();
  expect(open).toMatchObject({ rule_id: "finals_open", end_reason: "preempted" });
  expect(drawn).toMatchObject({ rule_id: "finals_drawn", end_reason: null });
  expect(drawn?.content).toMatchObject({ news: "drawn", season: "4" });
  const starts = started(fw);
  expect(starts).toHaveLength(2);
  expect(starts[1]?.effect).not.toBeNull();
  expect(onAirFor(starts[1])).toBe(180);
  await fw.later(170);
  expect((await fw.running())[1]?.end_reason).toBeNull();
  await fw.later(20);
  expect((await fw.running())[1]?.end_reason).toBe("expired");
});

run("a result after the teams card: its own card, 90 s, no cue", async () => {
  fw = await finalsWorld(T);
  await fw.deliver(news.drawn(T));
  await fw.later(30);
  await fw.deliver(news.decided(plus(0.5), "11"));
  await fw.later(10);
  const cards = await fw.running();
  expect(cards.map((c) => [c.rule_id, c.end_reason])).toEqual([["finals_drawn", "preempted"], ["finals_decided", null]]); // prettier-ignore
  expect(onAirFor(started(fw)[1])).toBe(90);
  expect(started(fw)[1]?.effect).toBeNull();
});

run("a result: 90 s with its round and match, or the Finals tab's seconds", async () => {
  fw = await finalsWorld(T);
  await fw.deliver(news.decided(T, "11"));
  const [card] = started(fw);
  expect(card?.content).toMatchObject({ news: "result", season: "4", round: 1, match: "11" });
  expect(onAirFor(card)).toBe(90);
  expect((await fw.running())[0]?.rule_id).toBe("finals_decided");
  await fw.pool.end();
  fw = await finalsWorld(T);
  fw.read = { ...READ, screens: { ...READ.screens, result_seconds: 240 } };
  await fw.deliver(news.decided(T, "11"));
  expect(onAirFor(started(fw)[0])).toBe(240);
});

run("a round's last result, the semi-final's and a final's game are result cards too", async () => {
  fw = await finalsWorld(T);
  // The card's kind (the round done, the finalists, the wins) is Screen's, from its read.
  await fw.deliver(news.decided(T, "15", 3));
  await fw.later(100);
  await fw.deliver(news.decided(plus(2), "16", 4));
  const cards = await fw.running();
  expect(cards.map((c) => c.content.news)).toEqual(["result", "result"]);
  expect(cards.map((c) => c.content.match)).toEqual(["15", "16"]);
});

run("nothing else brings Finals to the main spot", async () => {
  fw = await finalsWorld(T);
  for (const type of ["bot.finals.round_started", "bot.finals.final_known", "bot.finals.champions"])
    await fw.deliver(news.other(type, T));
  expect(await fw.running()).toEqual([]);
});

run("one card at a time: several results entered at once give only the newest", async () => {
  fw = await finalsWorld(T);
  await fw.deliver(news.decided(T, "11"));
  await fw.deliver(news.decided(T, "12"));
  await fw.deliver(news.decided(T, "13", 2));
  const cards = await fw.running();
  expect(cards).toHaveLength(1);
  expect(cards[0]?.content).toMatchObject({ match: "13", round: 2 });
  expect(started(fw)).toHaveLength(1);
});

run("a card no longer true ends at once: an undone result, on air or waiting", async () => {
  fw = await finalsWorld(T);
  await fw.deliver(news.decided(T, "11"));
  await fw.later(20);
  await fw.deliver(news.undone(plus(0.5), "11"));
  expect((await fw.running())[0]?.end_reason).toBe("source_ended");
  // Waiting behind a crew spotlight.
  await spotlight(fw);
  await fw.later(20);
  await fw.deliver(news.decided(plus(1), "12"));
  await fw.later(20);
  await fw.deliver(news.undone(plus(1.5), "12"));
  expect((await fw.running())[1]?.end_reason).toBe("source_ended");
});

run("a cancelled season ends its card at once", async () => {
  fw = await finalsWorld(T);
  await fw.deliver(news.drawn(T));
  await fw.later(30);
  await fw.deliver(news.cancelled(plus(0.5)));
  expect((await fw.running())[0]?.end_reason).toBe("source_ended");
});

run("Finals switched off: no card starts, and one on air ends at the next check", async () => {
  fw = await finalsWorld(T);
  fw.read = null;
  await fw.deliver(news.opened(T));
  expect(await fw.running()).toEqual([]);
  fw.read = READ;
  await fw.deliver(news.drawn(plus(1)));
  await fw.later(20);
  fw.read = null;
  await fw.later(10);
  expect((await fw.running())[0]?.end_reason).toBe("source_ended");
});

run("a card of another season than the bot reads is no longer true", async () => {
  fw = await finalsWorld(T);
  await fw.deliver(news.decided(T, "11"));
  await fw.later(10);
  fw.read = { ...READ, season: { id: "5", state: "register" } };
  await fw.later(10);
  expect((await fw.running())[0]?.end_reason).toBe("source_ended");
});

run(
  "something else has the main spot: the card waits up to 30 minutes, then it is gone",
  async () => {
    fw = await finalsWorld(T);
    await spotlight(fw);
    await fw.later(10);
    await fw.deliver(news.decided(plus(1 / 6), "11"));
    await fw.later(29 * 60);
    expect((await fw.running())[0]?.end_reason).toBeNull();
    await fw.later(60);
    expect((await fw.running())[0]?.end_reason).toBe("stale");
    expect(fw.onAir.size).toBe(0);
  },
);

run("the event's own tournament keeps the main spot in its window; the card waits", async () => {
  fw = await finalsWorld(T);
  await fw.item("tournament", plus(-5), plus(20));
  await fw.deliver(news.decided(T, "11"));
  expect(await fw.running()).toEqual([]);
  await fw.later(19 * 60);
  expect(await fw.running()).toEqual([]);
  await fw.later(2 * 60);
  const [card] = await fw.running();
  expect(card?.content).toMatchObject({ news: "result", match: "11" });
});

run(
  "a card already waiting when the tournament's window starts is kept aside until it ends",
  async () => {
    const f = await finalsWorld(T);
    fw = f;
    await fw.item("tournament", plus(1), plus(20));
    // An announcement holds the hero two minutes, so the card waits queued when the window opens.
    await fw.w.tx("demo", (c) =>
      f.w.engine.request(
        c,
        { class: "announcement", template: "announcement", content: { title: "Doors" }, origin: "crew", rule_id: null, why: "crew", regions: ["hero"], ttl_seconds: 120 }, // prettier-ignore
        f.w.now,
      ),
    );
    await fw.later(10);
    await fw.deliver(news.decided(plus(1 / 6), "11"));
    await fw.later(19 * 60);
    expect(fw.airLog.filter((a) => a.at < Date.parse(plus(20)))).toEqual([]);
    await fw.later(2 * 60);
    expect(fw.airLog.length).toBeGreaterThan(0);
    const live = (await fw.running()).filter((m) => m.end_reason === null);
    expect(live.map((m) => m.content)).toEqual([
      expect.objectContaining({ news: "result", match: "11" }),
    ]);
  },
);

run(
  "a tournament item with no end keeps the main spot an hour, as the scenes count it",
  async () => {
    fw = await finalsWorld(T);
    await fw.item("tournament", plus(-5), null);
    await fw.deliver(news.decided(T, "11"));
    expect(await fw.running()).toEqual([]);
    await fw.later(50 * 60);
    expect(await fw.running()).toEqual([]);
    fw.at(plus(56));
    await fw.deliver(news.decided(plus(56), "12"));
    const [card] = await fw.running();
    expect(card?.content).toMatchObject({ news: "result", match: "12" });
  },
);

run("the 1 s tick reads the bot for a running card once in 10 s, not every pass", async () => {
  fw = await finalsWorld(T);
  await fw.deliver(news.decided(T, "11"));
  let reads = 0;
  const f = fw;
  const pass = tickLoop(
    { db: f.w.db, engine: f.w.engine, flush: () => f.w.outbox.flush(), now: () => f.w.now, finalsNow: () => { reads += 1; return Promise.resolve(f.read); } }, // prettier-ignore
    (err) => {
      throw err;
    },
  );
  for (let s = 0; s < 10; s += 1) {
    await pass();
    f.w.now = new Date(f.w.now.getTime() + 1000);
  }
  expect(reads).toBe(1);
  await pass();
  expect(reads).toBe(2);
});

run("a sign-up card ends once the season is out of sign-up, on air or kept aside", async () => {
  fw = await finalsWorld(T);
  fw.read = REGISTER;
  await fw.deliver(news.opened(T));
  await fw.later(30);
  expect((await fw.running())[0]?.end_reason).toBeNull();
  // Sign-up closed in the app (the teams not drawn yet): the card ends at the next check.
  fw.read = { ...READ, season: { id: "4", state: "active" } };
  await fw.later(10);
  expect((await fw.running())[0]?.end_reason).toBe("source_ended");
  await fw.pool.end();
  fw = await finalsWorld(T);
  await fw.item("tournament", plus(-5), plus(10));
  fw.read = REGISTER;
  await fw.deliver(news.opened(T));
  fw.read = READ;
  await fw.later(12 * 60);
  expect(await fw.running()).toEqual([]);
  // News of a sign-up the bot no longer reads as open brings no card at all.
  await fw.deliver(news.opened(plus(12)));
  expect(await fw.running()).toEqual([]);
});

run("Moments off: no Finals card starts, and one kept aside is dropped", async () => {
  fw = await finalsWorld(T);
  fw.on = false;
  await fw.deliver(news.decided(T, "11"));
  expect(await fw.running()).toEqual([]);
  fw.on = true;
  await fw.item("tournament", plus(-5), plus(5));
  await fw.deliver(news.decided(plus(1 / 6), "12"));
  // The 1 s tick sees Moments off: the card kept for the window's end is gone.
  const f = fw;
  const pass = tickLoop(
    { db: f.w.db, engine: f.w.engine, flush: () => f.w.outbox.flush(), now: () => f.w.now, finalsNow: () => Promise.resolve(f.read), momentsOn: () => Promise.resolve(false) }, // prettier-ignore
    (err) => {
      throw err;
    },
  );
  await pass();
  await fw.later(6 * 60);
  expect(await fw.running()).toEqual([]);
});

run("a card that waits for the tournament's window longer than 30 minutes is gone", async () => {
  fw = await finalsWorld(T);
  await fw.item("tournament", plus(-5), plus(45));
  fw.read = REGISTER;
  await fw.deliver(news.opened(T));
  await fw.later(50 * 60);
  expect(await fw.running()).toEqual([]);
});

run("quiet hours: no card starts, and none comes afterwards for what happened then", async () => {
  fw = await finalsWorld(T);
  await fw.item("quiet_hours", plus(-10), plus(30));
  await fw.deliver(news.decided(T, "11"));
  await fw.later(40 * 60);
  expect(await fw.running()).toEqual([]);
});

run("quiet hours starting end a card that still waits, never one on air", async () => {
  fw = await finalsWorld(T);
  await fw.item("quiet_hours", plus(1), plus(60));
  await spotlight(fw);
  await fw.later(10);
  await fw.deliver(news.decided(plus(1 / 6), "11"));
  await fw.later(60);
  expect((await fw.running())[0]?.end_reason).toBe("stale");
});

run("the app back after half an hour away: its late news brings no card", async () => {
  fw = await finalsWorld(T);
  // The bot tells what was entered while the app was away with a fresh time, marked late.
  const late = (e: ReturnType<typeof news.decided>) => ({ ...e, data: { ...e.data, late: true } });
  await fw.deliver(late(news.decided(T, "11")));
  await fw.deliver(late(news.drawn(T)));
  expect(await fw.running()).toEqual([]);
  await fw.later(30);
  await fw.deliver(news.decided(plus(0.5), "12"));
  expect((await fw.running()).map((c) => c.content.match)).toEqual(["12"]);
});

run("quiet hours beginning while a card is on air: it plays out", async () => {
  fw = await finalsWorld(T);
  await fw.deliver(news.decided(T, "11"));
  await fw.later(30);
  await fw.item("quiet_hours", plus(0.5), plus(60));
  await fw.later(90);
  // Its whole time: quiet hours would have ended it `stale`.
  expect((await fw.running())[0]?.end_reason).toBe("expired");
});

run("the newest card kept aside wins the tournament's window, whatever the order", async () => {
  fw = await finalsWorld(T);
  await spotlight(fw);
  await fw.later(10);
  await fw.deliver(news.decided(plus(1 / 6), "11")); // queued behind the spotlight
  await fw.item("tournament", plus(0.25), plus(5));
  fw.at(plus(0.3));
  await fw.deliver(news.decided(plus(0.3), "12")); // in the window: kept aside
  await fw.later(10); // the queued one is put aside now, after the newer one
  await fw.w.tx("demo", (c) => c.query(`UPDATE moments SET ended_at = now(), end_reason = 'cleared' WHERE template = 'spotlight'`)); // prettier-ignore
  await fw.until(plus(6));
  const shown = started(fw).filter((o) => o.template === "finals_card");
  expect(shown.map((o) => (o.content as Record<string, unknown>).match)).toEqual(["12"]);
});

run("while the bot gives no answer, a card Screen leaves unplaced ends", async () => {
  fw = await finalsWorld(T);
  await fw.deliver(news.decided(T, "11"));
  fw.read = undefined;
  fw.unplace = true; // Screen cannot fill the card without the bot's read
  await fw.later(20);
  expect((await fw.running())[0]?.end_reason).toBe("stale");
  await fw.pool.end();
  fw = await finalsWorld(T);
  await fw.deliver(news.decided(T, "11"));
  fw.read = undefined; // placed: it plays its time
  await fw.later(60);
  expect((await fw.running())[0]?.end_reason).toBeNull();
});

run("after a break: old news brings no card", async () => {
  fw = await finalsWorld(T);
  // A restart or a newly connected app: the bot tells nothing old (the app's return: late news),
  // and Moments takes news older than the class's stale_after as none, so a replay after its own
  // break shows none.
  await fw.deliver(news.decided(plus(-31), "11"));
  await fw.deliver(news.opened(plus(-45)));
  expect(await fw.running()).toEqual([]);
  await fw.deliver(news.drawn(plus(-5)));
  expect(await fw.running()).toHaveLength(1);
});

run("a rule switched off brings no card", async () => {
  fw = await finalsWorld(T);
  await fw.w.tx("demo", (c) =>
    c.query(
      `INSERT INTO moments_rules (rule_id, settings, revision) VALUES ('finals_decided', $1, 1)`,
      [JSON.stringify({ enabled: false })],
    ),
  );
  await fw.deliver(news.decided(T, "11"));
  expect(await fw.running()).toEqual([]);
});
