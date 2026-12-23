// The demo feed (#1493, O3): an evening of the bot's counts and the tournament's standings, on the
// demo event's streams only, the last minute counted now.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { TENANT, feedEvents, minuteEvents } from "./demo-feed.mjs";

const FEED = JSON.parse(await readFile(new URL("../events/demo/live-feed.json", import.meta.url), "utf8")); // prettier-ignore
const SCRIPT = fileURLToPath(new URL("./demo-feed.mjs", import.meta.url));
const NOW = Date.parse("2026-12-22T19:40:00Z");

test("replays an evening of the bot's counts and the tournament's standings, on the demo event only", () => {
  const minutes = feedEvents(FEED, NOW);
  assert.ok(minutes.length >= 20, "an evening, not a moment");
  const events = minutes.flat();
  assert.ok(events.every(({ event }) => event.tenant === TENANT && TENANT === "demo"));
  assert.ok(events.every(({ stream, event }) => stream === `t:demo:events:${event.source}`));
  const types = new Set(events.map(({ event }) => event.type));
  assert.deepEqual([...types].sort(), ["bot.presence.counted", "bot.voice.counted", "tournament.leaderboard.changed"]); // prettier-ignore
  // Every minute counted, a minute apart, the last one now.
  const counted = events.filter(({ event }) => event.type === "bot.presence.counted").map(({ event }) => Date.parse(event.data.counted_at)); // prettier-ignore
  assert.equal(counted.at(-1), NOW);
  assert.ok(counted.every((at, i) => i === 0 || at - counted[i - 1] === 60_000));
  // Counts only: no person in the bot's events, only public room names.
  for (const { event } of events.filter(({ event }) => event.source === "bot")) {
    assert.equal(event.data.interval_seconds, 60);
    assert.ok(!JSON.stringify(event.data).includes("user_id"));
  }
  const first = minutes[0][0].event.data;
  const last = minutes.at(-1)[0].event.data;
  assert.ok(last.online > first.online, "the hall fills over the evening");
});

test("stamps each minute when it is written, so the last is counted now however long the replay", () => {
  const last = FEED.minutes.length - 1;
  const at = (n, nowMs) => Date.parse(minuteEvents(FEED, n, nowMs)[0].event.data.counted_at);
  // The last minute written 35 s after the first: counted then, not when the replay began.
  assert.equal(at(last, NOW + 35_000), NOW + 35_000);
  assert.equal(at(0, NOW), NOW - last * 60_000);
  assert.deepEqual(minuteEvents(FEED, 3, NOW).map(({ event }) => event.type), feedEvents(FEED, NOW)[3].map(({ event }) => event.type)); // prettier-ignore
});

test("refuses a feed for any other event", () => {
  assert.throws(() => feedEvents({ ...FEED, tenant: "alpha" }, NOW), /demo event only/);
  assert.throws(() => minuteEvents({ ...FEED, tenant: "alpha" }, 0, NOW), /demo event only/);
});

test("prints its events with --dry-run, refuses another event's feed and an unknown option", async () => {
  const dry = spawnSync(process.execPath, [SCRIPT, "--dry-run"], { encoding: "utf8" });
  assert.equal(dry.status, 0, dry.stderr);
  const lines = dry.stdout.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, feedEvents(FEED, NOW).flat().length);
  const other = join(tmpdir(), `demo-feed-other-${process.pid}.json`);
  await writeFile(other, JSON.stringify({ ...FEED, tenant: "alpha" }));
  const refused = spawnSync(process.execPath, [SCRIPT, "--dry-run", other], { encoding: "utf8" });
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /demo event only/);
  await rm(other);
  const unknown = spawnSync(process.execPath, [SCRIPT, "--tenant", "alpha"], { encoding: "utf8" });
  assert.equal(unknown.status, 2);
});
