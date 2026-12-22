#!/usr/bin/env node
// The demo feed (#1493, O3): replays events/demo/live-feed.json, an evening of the bot's minute
// counts and the tournament's standings, on the demo event's streams, so the screens and the
// stack's tests show live boxes without Discord, as the games feed does (events/demo/README.md).
// The demo event only: the feed names its tenant, and no other is ever written.
//
//   scripts/demo-feed.mjs [--dry-run] [FEED]
//
// The minutes go out a second apart in the real time, each counted as many minutes ago as are
// left of the feed, so the last one is counted now and the screens draw it live. Through
// LANSTAGE_DEMO_COMPOSE's Valkey (default `docker compose -f deploy/compose.yml -f
// deploy/compose.ci.yml`), as scripts/demo-stack-test-games does; --dry-run prints the events.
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
 * The feed's events at `nowMs`, minute by minute: each `{stream, event}`, the minute `n` of `N`
 * counted `N - 1 - n` minutes before `nowMs`. Refuses a feed for any event but the demo one.
 */
export function feedEvents(feed, nowMs) {
  if (feed.tenant !== TENANT) throw new Error(`the demo feed is for the demo event only, not ${feed.tenant}`); // prettier-ignore
  const step = (feed.interval_seconds ?? 60) * 1000;
  const last = feed.minutes.length - 1;
  return feed.minutes.map((m, n) => {
    const at = new Date(nowMs - (last - n) * step).toISOString().replace(/\.\d{3}Z$/, "Z");
    const counted = { counted_at: at, interval_seconds: step / 1000 };
    const bot = [
      envelope("bot", "bot.presence.counted", at, { ...counted, ...m.presence }),
      envelope("bot", "bot.voice.counted", at, { ...counted, rooms: m.voice ?? [] }),
    ];
    const tourney = (m.tournament ?? []).map((e) => envelope("tournament", e.type, at, e.data));
    return [...bot, ...tourney].map((event) => ({ stream: `t:${TENANT}:events:${event.source}`, event })); // prettier-ignore
  });
}

async function main(args) {
  const dry = args.includes("--dry-run");
  const path = args.find((a) => !a.startsWith("--")) ?? FEED;
  const unknown = args.filter((a) => a.startsWith("--") && a !== "--dry-run");
  if (unknown.length > 0) {
    console.error(`demo-feed: unknown option ${unknown[0]}; usage: scripts/demo-feed.mjs [--dry-run] [FEED]`);
    return 2;
  }
  const feed = JSON.parse(await readFile(path, "utf8"));
  let minutes;
  try {
    minutes = feedEvents(feed, Date.now());
  } catch (err) {
    console.error(`demo-feed: ${err.message}`);
    return 2;
  }
  const compose = (process.env.LANSTAGE_DEMO_COMPOSE ?? "docker compose -f deploy/compose.yml -f deploy/compose.ci.yml").split(/\s+/); // prettier-ignore
  for (const [n, minute] of minutes.entries()) {
    for (const { stream, event } of minute) {
      if (dry) {
        console.log(JSON.stringify({ stream, event }));
        continue;
      }
      const xadd = [...compose.slice(1), "exec", "-T", "valkey", "valkey-cli", "XADD", stream, "*", "event", JSON.stringify(event)]; // prettier-ignore
      const r = spawnSync(compose[0], xadd, { stdio: ["ignore", "ignore", "inherit"] });
      if (r.status !== 0) {
        console.error(`demo-feed: writing minute ${String(n)} to ${stream} failed`);
        return 1;
      }
    }
    if (!dry && n < minutes.length - 1) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!dry) console.log(`demo-feed: ${String(minutes.length)} minutes on the ${TENANT} event`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
