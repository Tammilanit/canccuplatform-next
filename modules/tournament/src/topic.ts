/**
 * Notify's `tournament` topic, owned by the tournament (contracts/notify.md, Topics and sources;
 * D11, #948): the event part tells whoever opted in that sign-up opens, reopens or has its last
 * call; the personal part tells those who asked to be reminded of the last call, each player that
 * their match is called, and, urgent, a player not in voice where to go (where-to-go.ts). Notify
 * applies each person's channels: a `discord_dm: false` holds the DM back, and someone without
 * push gets the DM fallback. Sent at every start by every container (idempotent).
 */
import type { Logger, ServiceIdentity } from "@canccu/kit";

type Condition = { field: string; op: string; value?: unknown };

/** The personal part's triggers carry `audience` in their dedupe key: an event that also has an
 * event-wide trigger (the last call) then makes one of each, not one of the two. */
const BOTH = ["id", "audience"];

/** Exactly the contract's JSON block (test/topic.test.ts holds the two together). */
export const TOURNAMENT_TOPIC = {
  key: "tournament",
  owner: "tournament",
  title: "Tournament",
  description: "Sign-ups, last calls, your matches and where to go",
  parts: {
    event: {
      scope: "event",
      channels: ["push", "discord_dm"],
      defaults: { push: false, discord_dm: false },
    },
    personal: {
      scope: "user",
      channels: ["push", "discord_dm"],
      defaults: { push: true, discord_dm: false },
    },
  },
  triggers: [
    {
      event: "tournament.registration.opened",
      part: "event",
      audience: { value: "public" },
      title: "Sign-up open: {data.session.name}",
      body: "Starts at {data.session.starts_at|time}",
      url: "/tournament/",
      expires_at: "data.session.registration_closes_at",
    },
    {
      event: "tournament.registration.reopened",
      part: "event",
      audience: { value: "public" },
      title: "Sign-up reopened: {data.session.name}",
      body: "Open until {data.until|time}",
      url: "/tournament/",
      expires_at: "data.until",
    },
    {
      event: "tournament.registration.last_call",
      part: "event",
      audience: { value: "public" },
      dedupe_by: BOTH,
      title: "Last call: {data.session.name}",
      body: "Sign-up closes at {data.closes_at|time}",
      url: "/tournament/",
      expires_at: "data.closes_at",
    },
    {
      event: "tournament.registration.last_call",
      part: "personal",
      recipients: { user_field: "data.user_ids" },
      dedupe_by: BOTH,
      title: "Last call: {data.session.name}",
      body: "You asked to be reminded: sign-up closes at {data.closes_at|time}",
      url: "/tournament/",
      expires_at: "data.closes_at",
    },
    {
      event: "tournament.match.called",
      part: "personal",
      recipients: { user_field: "data.user_ids" },
      urgent: true,
      title: "Your match is called: {data.match.label}",
      body: "{data.session.name}: join your room now",
      url: "/notify/play",
    },
    personalWhere(
      [{ field: "data.team", op: "exists" }],
      "{data.session.name}: you play for {data.team}",
    ),
    personalWhere(
      [{ field: "data.team", op: "eq", value: null }],
      "{data.session.name} is starting: join the room",
    ),
  ],
};

/** Where to go: urgent, one text for a team, one for a solo player (the lobby). */
function personalWhere(where: Condition[], body: string) {
  return {
    event: "tournament.player.where_to_go",
    part: "personal",
    recipients: { user_field: "data.user_ids" },
    where,
    urgent: true,
    title: "Go to {data.room.name} now",
    body,
    url: "/notify/play",
    expires_after_minutes: 60,
  };
}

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
 * body would get the same answer; the tournament serves on, and the log says why).
 */
export async function registerTopic(
  notifyUrl: string,
  service: ServiceIdentity,
  o: Options = {},
): Promise<boolean> {
  const send = o.fetch ?? fetch;
  const sleep = o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const url = `${notifyUrl.replace(/\/+$/, "")}/internal/notify/topic-types/tournament`;
  let pause = FIRST_PAUSE_MS;
  for (;;) {
    const res = await send(url, {
      method: "PUT",
      headers: { "content-type": "application/json", ...service.headers("notify") },
      body: JSON.stringify(TOURNAMENT_TOPIC),
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (res !== null && res.status < 400) {
      o.log?.info("tournament topic registered with notify");
      return true;
    }
    if (res !== null && res.status < 500 && !PASSING.has(res.status)) {
      o.log?.error(
        { status: res.status, body: (await res.text().catch(() => "")).slice(0, 500) },
        "notify refused the tournament topic",
      );
      return false;
    }
    pause = res !== null && PASSING.has(res.status) ? MAX_PAUSE_MS : pause;
    await sleep(pause);
    pause = Math.min(pause * 2, MAX_PAUSE_MS);
  }
}
