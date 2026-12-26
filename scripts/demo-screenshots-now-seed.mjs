// What Now shows beside the run of show (#1557, drawings now-390 and now-1280), for the notify
// group's shots (scripts/demo-screenshots-schedule.mjs): the crew's message, an open pizza order
// with the CI session's pizza in it, and a hot game, made through the APIs and the bus the other
// groups' shots use (Moments' announcements, the Food pages' order, the Games pages' feed). The
// notify group runs last in its shard, so none of them reaches another group's screens. The
// message is withdrawn and the order cancelled afterwards; the surge stays on, as only counts
// that come back low end one (contracts/games.md, Surges), and a second run on a kept stack then
// finds the game still hot instead of in its cool-down.
import { readFile } from "node:fs/promises";
import { expect } from "../modules/screen/test/stack/client.mjs";
import { sendAsBot } from "./demo-screenshots-bus.mjs";
import { moments } from "./demo-screenshots-moments.mjs";
import { api, openOrder, orderingOpen } from "./demo-screenshots-pizza-api.mjs";
import { pizzerias } from "./demo-screenshots-pizza.mjs";

const PILOTS = "g_100000000000000002";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(what, test, seconds = 60) {
  for (let i = 0; i < seconds; i++) {
    if (await test()) return;
    await sleep(1000);
  }
  throw new Error(`${what}: not within ${seconds} s`);
}

/** The crew's latest message: an info card for the screens, which the hub lists as live. */
async function message() {
  const r = await moments("POST", "/api/moments/announcements", {
    title: "Prize draw at the stage",
    body: "Bring your ticket",
    level: "info",
    channels: { screen: true },
    duration_seconds: 900,
  });
  if (r.status !== 201) throw new Error(`the crew's message: HTTP ${r.status} ${JSON.stringify(r.body)}`); // prettier-ignore
  return async () => {
    const off = await moments("POST", `/api/moments/announcements/${r.body.id}/withdraw`, {});
    if (off.status !== 200) throw new Error(`withdrawing the crew's message: HTTP ${off.status}`);
  };
}

/** An order open for 45 minutes with the CI session's pizza, so For you has it too. */
async function order() {
  await orderingOpen();
  const pz = await pizzerias();
  const menu = expect(await api("GET", `/api/pizza/pizzerias/${pz}`), 200, "the menu").body.menu;
  const closes_at = new Date(Date.now() + 45 * 60_000).toISOString();
  const id = expect(await openOrder({ pizzeria_id: pz, closes_at }), 201, "opening an order").body.id; // prettier-ignore
  const item = menu.items.find((i) => i.number === "1");
  expect(
    await api("POST", `/api/pizza/orders/${id}/items`, { kind: "menu", menu_item_id: item.id }),
    201,
    "adding a pizza",
  );
  return async () => {
    const r = await api("POST", `/api/pizza/orders/${id}/cancel`, { reason: "the shots are done" });
    expect(r, 200, "cancelling the order");
  };
}

/** The demo feed's minutes, a second apart, as the Games pages' shots send them: Space Pilots rises. */
async function hotGame(demo) {
  const hot = async () => String((await demo.call("GET", "/")).body).includes('data-box="hot"');
  if (await hot()) return;
  const feed = JSON.parse(await readFile(new URL("../events/demo/games-feed.json", import.meta.url), "utf8")); // prettier-ignore
  const minute = (n) =>
    sendAsBot(
      "bot.activities.counted",
      {
        counted_at: new Date(Date.now() + n * 1000).toISOString(),
        interval_seconds: feed.interval_seconds,
        activities: feed.minutes[n],
      },
      "demo",
    );
  await minute(0);
  // A stream new to games is found at its next rescan (within 30 s) and read from its start.
  await until("the feed's first games in the catalogue", async () => {
    const r = await demo.call("GET", "/api/games/catalogue");
    return r.status === 200 && r.body.games.some((g) => g.id === PILOTS);
  });
  for (let n = 1; n < feed.minutes.length; n++) await minute(n);
  await until("Space Pilots hot on Now", hot);
}

/** Seeds Now's boxes; answers how to take back what can be taken back. */
export async function seedNow(demo) {
  const undo = [];
  try {
    undo.push(await message());
    undo.push(await order());
    await hotGame(demo);
  } catch (err) {
    await unseed(undo).catch(() => undefined);
    throw err;
  }
  return () => unseed(undo);
}

async function unseed(undo) {
  const failed = [];
  for (const step of undo.splice(0)) await step().catch((err) => failed.push(err.message));
  if (failed.length) throw new Error(failed.join("; "));
}
