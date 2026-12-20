/** What the scoring tests share: a locked session, its roster, a score screen and the reader on. */
import sharp from "sharp";
import { createSession, nameOf, signUp } from "./helpers.js";
import type { SessionJson, World } from "./helpers.js";
import type { RunView } from "../src/types.js";

export const png = (): Promise<Buffer> =>
  sharp({ create: { width: 64, height: 36, channels: 3, background: "#123456" } })
    .png()
    .toBuffer();

/** An image body sent as `who`, as the scoring page and the hub do; `key` for a retry. */
export const upload = async (w: World, who: string, url: string, bytes: Buffer, key?: string) =>
  w.app.inject({
    method: "POST",
    url,
    headers: {
      host: "demo.test",
      cookie: `lanstage_session=${who}`,
      "content-type": "image/png",
      "idempotency-key": key ?? `up-${String(Math.random()).slice(2)}`,
    },
    payload: bytes,
  });

export const runOf = (w: World, s: SessionJson): RunView => {
  const r = w.matches.runs.get(s.run_id);
  if (r === undefined) throw new Error("no run");
  return r;
};

/** The side (entrant) id of a player `p<n>` in the run. */
export const sideOf = (w: World, s: SessionJson, who: string): string => {
  const e = runOf(w, s).entrants.find((x) => x.user_id === `u_${who}`);
  if (e === undefined) throw new Error(`no entrant ${who}`);
  return e.id;
};

/** A solo heat of `who`, signed up and locked: one match of every player. */
export async function lockedHeat(w: World, who: string[], body: Record<string, unknown> = {}) {
  const s = await createSession(w, { mode: "one_match", ...body });
  await signUp(w, s.id, ...who);
  await w.matches.lock(s.run_id);
  return { s, match: `${s.id}-m1`, base: `/api/tournament/sessions/${s.id}/matches/${s.id}-m1` };
}

/** The Lock roster: `present` in the lobby, the other entrants missing, `possible` walk-ins. */
export function lockRoster(w: World, s: SessionJson, present: string[], possible: string[] = []) {
  const run = runOf(w, s);
  w.matches.rosters.set(s.run_id, [
    {
      id: "ro_1",
      kind: "lock",
      source: "bot",
      captured_at: new Date().toISOString(),
      rows: [
        ...run.entrants.map((e) => ({
          entrant_id: e.id,
          person: { user_id: e.user_id, discord_user_id: e.discord_user_id, name: e.name },
          status: present.includes(String(e.user_id).slice(2)) ? "present" : "missing",
          room_key: "lobby",
          dwell_seconds: 700,
        })),
        ...possible.map((p) => ({
          entrant_id: null,
          person: { user_id: `u_${p}`, discord_user_id: null, name: nameOf(p) },
          status: "possible",
          room_key: "lobby",
          dwell_seconds: 650,
        })),
      ],
    },
  ]);
}

/** The lead turns the reader on and an integrations admin sets its key. */
export async function readerOn(w: World): Promise<void> {
  const on = await w.call("lead", "PUT", "/api/tournament/reader", { enabled: true });
  if (on.statusCode !== 200) throw new Error(`reader on: ${on.body}`);
  const key = await w.call("admin", "PUT", "/api/tournament/reader/key", {
    api_key: "sk-test-key-0123456789-abcd",
  });
  if (key.statusCode !== 200) throw new Error(`reader key: ${key.body}`);
}

export const player = (name: string, place: number | null, stats: Record<string, number> = {}) => ({
  name,
  team: null,
  place,
  stats,
  unsure: false,
});
