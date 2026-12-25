/**
 * Notify's `game` topic, owned by games (contracts/notify.md, Topics and sources; D11, #1263):
 * when a game surges, the people who follow it among the event's members hear "<game> is hot"
 * (U5), as text (L4: Notify shows no images). The push expires when the surge ends or after 30
 * minutes, whichever is first (U6), so quiet hours never deliver a stale one. Follows move with
 * a merge. Sent at every start by every container (idempotent).
 */
import type { Logger, ServiceIdentity } from "@lanstage/kit";

/** Exactly the contract's JSON block (test/topic.test.ts holds the two together). */
export const GAME_TOPIC = {
  key: "game",
  owner: "games",
  title: "Games you follow",
  description: "When a game you follow gets hot at the event",
  parts: {
    personal: {
      scope: "entity",
      channels: ["push", "discord_dm"],
      defaults: { push: true, discord_dm: false },
      entity: {
        type: "game",
        merged: { event: "games.game.merged", from: "data.game_id", into: "data.into_game_id" },
      },
    },
  },
  triggers: [
    {
      event: "games.surge.started",
      part: "personal",
      audience: { value: "attendees" },
      recipients: { entity_field: "data.game.id" },
      title: "{data.game.name} is hot",
      body: "{data.players} playing right now. Join them?",
      fi: {
        title: "{data.game.name} on nyt kuuma",
        body: "{data.players} pelaa juuri nyt. Mukaan?",
      },
      // The game's page in the hub, which the Games pages serve.
      url: "/games/{data.game.id}",
      expires_after_minutes: 30,
      expires_on: { event: "games.surge.ended", entity_field: "data.game.id" },
    },
  ],
};

const FIRST_PAUSE_MS = 1000;
const MAX_PAUSE_MS = 60_000;
// Refusals that can pass by themselves: Notify not knowing the module's key yet (401), a Notify
// older than the path (404), a timeout (408), a rate limit (429). Tried again at the longest pause.
const PASSING = new Set([401, 404, 408, 429]);

interface Options {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: Logger;
}

/**
 * PUTs the registration until Notify takes it (true), or refuses it for good (false: the same
 * body would get the same answer; games serves on, and the log says why).
 */
export async function registerTopic(
  notifyUrl: string,
  service: ServiceIdentity,
  o: Options = {},
): Promise<boolean> {
  const send = o.fetch ?? fetch;
  const sleep = o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const url = `${notifyUrl.replace(/\/+$/, "")}/internal/notify/topic-types/game`;
  let pause = FIRST_PAUSE_MS;
  for (;;) {
    const res = await send(url, {
      method: "PUT",
      headers: { "content-type": "application/json", ...service.headers("notify") },
      body: JSON.stringify(GAME_TOPIC),
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (res !== null && res.status < 400) {
      o.log?.info("game topic registered with notify");
      return true;
    }
    if (res !== null && res.status < 500 && !PASSING.has(res.status)) {
      o.log?.error(
        { status: res.status, body: (await res.text().catch(() => "")).slice(0, 500) },
        "notify refused the game topic",
      );
      return false;
    }
    pause = res !== null && PASSING.has(res.status) ? MAX_PAUSE_MS : pause;
    await sleep(pause);
    pause = Math.min(pause * 2, MAX_PAUSE_MS);
  }
}
