#!/usr/bin/env node
// The demo feed (#1493, O3): replays events/demo/live-feed.json, an evening of the bot's minute
// counts and the tournament's standings, on the demo event's streams, so the screens and the
// stack's tests show live boxes without Discord, as the games feed does (events/demo/README.md).
// The demo event only: the feed names its tenant, and no other is ever written.
//
//   scripts/demo-feed.mjs [--dry-run] [FEED]
//
// The minutes go out a second apart in the real time, each stamped when it is written as many
// minutes ago as are left of the feed, so the last one is counted now, however long the replay
// took, and the screens draw it live. Through LANSTAGE_DEMO_COMPOSE's Valkey (default `docker
// compose -f deploy/compose.yml -f deploy/compose.ci.yml`), as scripts/demo-stack-test-games
// does; --dry-run prints the events.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const TENANT = "demo";
const FEED = fileURLToPath(new URL("../events/demo/live-feed.json", import.meta.url));

const envelope = (source, type, time, data) => ({
  id: randomUUID(), type, version: 1, time, source, tenant: TENANT, data,
}); // prettier-ignore

/**
 * The events of the feed's minute `n` of `N`, written at `nowMs`: each `{stream, event}`, counted
 * `N - 1 - n` minutes before it. Refuses a feed for any event but the demo one.
 */
export function minuteEvents(feed, n, nowMs) {
  if (feed.tenant !== TENANT) throw new Error(`the demo feed is for the demo event only, not ${feed.tenant}`); // prettier-ignore
  const step = (feed.interval_seconds ?? 60) * 1000;
  const m = feed.minutes[n];
  const at = new Date(nowMs - (feed.minutes.length - 1 - n) * step).toISOString().replace(/\.\d{3}Z$/, "Z"); // prettier-ignore
  const counted = { counted_at: at, interval_seconds: step / 1000 };
  const bot = [
    envelope("bot", "bot.presence.counted", at, { ...counted, ...m.presence }),
    envelope("bot", "bot.voice.counted", at, { ...counted, rooms: m.voice ?? [] }),
  ];
  const tourney = (m.tournament ?? []).map((e) => envelope("tournament", e.type, at, e.data));
  return [...bot, ...tourney].map((event) => ({ stream: `t:${TENANT}:events:${event.source}`, event })); // prettier-ignore
}

/** The feed's events as if every minute were written at `nowMs` (the dry run's). */
export const feedEvents = (feed, nowMs) => feed.minutes.map((_, n) => minuteEvents(feed, n, nowMs));

async function main(args) {
  const dry = args.includes("--dry-run");
  const path = args.find((a) => !a.startsWith("--")) ?? FEED;
  const unknown = args.filter((a) => a.startsWith("--") && a !== "--dry-run");
  if (unknown.length > 0) {
    console.error(`demo-feed: unknown option ${unknown[0]}; usage: scripts/demo-feed.mjs [--dry-run] [FEED]`);
    return 2;
  }
  const feed = JSON.parse(await readFile(path, "utf8"));
  try {
    if (dry) {
      for (const { stream, event } of feedEvents(feed, Date.now()).flat()) console.log(JSON.stringify({ stream, event })); // prettier-ignore
      return 0;
    }
    minuteEvents(feed, 0, Date.now());
  } catch (err) {
    console.error(`demo-feed: ${err.message}`);
    return 2;
  }
  const compose = (process.env.LANSTAGE_DEMO_COMPOSE ?? "docker compose -f deploy/compose.yml -f deploy/compose.ci.yml").split(/\s+/); // prettier-ignore
  const count = feed.minutes.length;
  for (let n = 0; n < count; n++) {
    for (const { stream, event } of minuteEvents(feed, n, Date.now())) {
      const xadd = [...compose.slice(1), "exec", "-T", "valkey", "valkey-cli", "XADD", stream, "*", "event", JSON.stringify(event)]; // prettier-ignore
      const r = spawnSync(compose[0], xadd, { stdio: ["ignore", "ignore", "inherit"] });
      if (r.status !== 0) {
        console.error(`demo-feed: writing minute ${String(n)} to ${stream} failed`);
        return 1;
      }
    }
    if (n < count - 1) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.log(`demo-feed: ${String(count)} minutes on the ${TENANT} event`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
