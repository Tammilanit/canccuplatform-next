/**
 * Finals news in the main spot (#1723; contracts/moments.md, Built-in rules), its edges: late
 * news from the app's return, quiet hours beginning over a card on air, two cards kept aside for
 * the tournament's window, and a card Screen cannot place while the bot gives no answer.
 */
import { afterEach, expect, it } from "vitest";
import { DATABASE_URL } from "./helpers.js";
import { finalsWorld, news } from "./finals-kit.js";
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
