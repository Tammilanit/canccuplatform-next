/**
 * Notify's `tournament` topic, owned by the tournament (contracts/notify.md, Topics and sources;
 * D11, #948): the event part tells whoever opted in that sign-up opens, reopens or has its last
 * call; the personal part tells those who asked to be reminded of the last call, each player that
 * their match is called, and, urgent, a player not in voice where to go (where-to-go.ts). Notify
 * applies each person's channels: a `discord_dm: false` holds the DM back, and someone without
 * push gets the DM fallback. Sent at every start by every container (idempotent).
 */
import type { Logger, ServiceIdentity } from "@lanstage/kit";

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
      fi: {
        title: "Ilmoittautuminen auki: {data.session.name}",
        body: "Alkaa klo {data.session.starts_at|time}",
      },
      url: "/tournament/",
      expires_at: "data.session.registration_closes_at",
    },
    {
      event: "tournament.registration.reopened",
      part: "event",
      audience: { value: "public" },
      title: "Sign-up reopened: {data.session.name}",
      body: "Open until {data.until|time}",
      fi: {
        title: "Ilmoittautuminen avattiin uudelleen: {data.session.name}",
        body: "Auki klo {data.until|time} asti",
      },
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
      fi: {
        title: "Viimeinen tilaisuus: {data.session.name}",
        body: "Ilmoittautuminen sulkeutuu klo {data.closes_at|time}",
      },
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
      fi: {
        title: "Viimeinen tilaisuus: {data.session.name}",
        body: "Pyysit muistutusta: ilmoittautuminen sulkeutuu klo {data.closes_at|time}",
      },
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
      fi: {
        title: "Ottelusi kutsutaan: {data.match.label}",
        body: "{data.session.name}: liity puhekanavallesi nyt",
      },
      url: "/notify/play",
    },
    personalWhere("exists", ["Go to {data.room.name} now", "{data.session.name}: you play for {data.team}"], ["Mene nyt puhekanavalle {data.room.name}", "{data.session.name}: pelaat joukkueessa {data.team}"]), // prettier-ignore
    personalWhere("solo", ["Go to {data.room.name} now", "{data.session.name} is starting: join the room"], ["Mene nyt puhekanavalle {data.room.name}", "{data.session.name} alkaa: liity puhekanavalle"]), // prettier-ignore
    // The bot may know no room for the key (contracts/bot.md): the text then names none.
    personalWhere("exists", ["Your match is called: join your team's room", "{data.session.name}: you play for {data.team}"], ["Ottelusi kutsutaan: liity joukkueesi puhekanavalle", "{data.session.name}: pelaat joukkueessa {data.team}"], null), // prettier-ignore
    personalWhere("solo", ["Your match is called: join the room", "{data.session.name} is starting"], ["Ottelusi kutsutaan: liity puhekanavalle", "{data.session.name} alkaa"], null), // prettier-ignore
  ],
};

/**
 * Where to go: urgent; a team player's text or a solo player's (the lobby), each with the room
 * or, when the event's `room` is null, without it.
 */
function personalWhere(
  team: "exists" | "solo",
  [title, body]: [string, string],
  [fiTitle, fiBody]: [string, string],
  room?: null,
) {
  const where: Condition[] = [
    team === "exists"
      ? { field: "data.team", op: "exists" }
      : { field: "data.team", op: "eq", value: null },
    room === null
      ? { field: "data.room", op: "eq", value: null }
      : { field: "data.room", op: "exists" },
  ];
  return {
    event: "tournament.player.where_to_go",
    part: "personal",
    recipients: { user_field: "data.user_ids" },
    where,
    urgent: true,
    title,
    body,
    fi: { title: fiTitle, body: fiBody },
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
