/**
 * The bot's answers to the run's requests (contracts/matches.md, The Discord work). Each names
 * its request in `ref` ({module: "matches", id}); delivery is at least once, so an answer to a
 * request already answered changes nothing (E12).
 */
import type { Event } from "@lanstage/kit";
import { onRun } from "./act.js";
import type { Work } from "./act.js";
import type { AppDeps } from "./http.js";
import { LOBBY, releaseRooms, teamRoom } from "./discord.js";
import { rowsFromBot, saveRoster } from "./rosters.js";
import type { Actor } from "./types.js";

const BOT: Actor = { user_id: null, name: "bot", service: "bot" };

export const ANSWERS = new Set([
  "bot.voice_channels.created",
  "bot.voice_channels.removed",
  "bot.voice_roster.captured",
  "bot.voice_members.moved",
]);

type Data = Record<string, unknown>;

async function answered(w: Work, id: string, answer: Data): Promise<void> {
  await w.c.query(
    `UPDATE matches_requests SET state = 'answered', answered_at = $2, answer = $3 WHERE id = $1`,
    [id, w.now, JSON.stringify(answer)],
  );
  w.touch();
}

const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);

async function forget(w: Work, data: Data): Promise<string[]> {
  const given: unknown[] = Array.isArray(data.channel_ids) ? data.channel_ids : [];
  const ids = given.filter((x): x is string => typeof x === "string");
  await w.c.query(`DELETE FROM matches_rooms WHERE run_id = $1 AND channel_id = ANY($2)`, [
    w.r.run.id,
    ids,
  ]);
  return ids;
}

async function apply(w: Work, type: string, id: string, data: Data): Promise<void> {
  const q = w.r.requests.find((x) => x.id === id);
  if (q === undefined || q.state === "answered") return;
  switch (type) {
    case "bot.voice_channels.created": {
      // Asked for before Cancel or Score ready, made after: nobody will use them, so they go.
      const over = w.r.run.state === "cancelled" || w.r.run.state === "done";
      if (over) {
        const ids = list(data.channels)
          .map((ch) => ch.channel_id)
          .filter((x): x is string => typeof x === "string");
        await answered(w, id, { channels: data.channels ?? [] });
        await releaseRooms(w, w.r.run.state === "done" ? "finished" : "cancelled", ids);
        break;
      }
      for (const ch of list(data.channels)) {
        if (typeof ch.channel_id !== "string") continue;
        const key = typeof ch.team_id === "string" ? teamRoom(ch.team_id) : LOBBY;
        await w.c.query(
          `INSERT INTO matches_rooms (run_id, room_key, channel_id, name) VALUES ($1, $2, $3, $4)
           ON CONFLICT (tenant_id, run_id, room_key) DO UPDATE SET channel_id = EXCLUDED.channel_id, name = EXCLUDED.name`,
          [w.r.run.id, key, ch.channel_id, typeof ch.name === "string" ? ch.name : key],
        );
      }
      await answered(w, id, { channels: data.channels ?? [] });
      break;
    }
    case "bot.voice_channels.removed": {
      const ids = await forget(w, data);
      await answered(w, id, { channel_ids: ids, reason: data.reason ?? null });
      break;
    }
    case "bot.voice_roster.captured": {
      const kind = q.payload.kind === "lock" ? "lock" : "lobby";
      const at = typeof data.captured_at === "string" ? new Date(data.captured_at) : w.now;
      await saveRoster(
        w,
        kind,
        "bot",
        rowsFromBot(w.r, data.channels),
        Number.isNaN(at.getTime()) ? w.now : at,
      );
      // The roster lives in its own table; the request keeps only that it was answered.
      await answered(w, id, { captured_at: data.captured_at ?? null });
      break;
    }
    case "bot.voice_members.moved":
      await answered(w, id, {
        moved: data.moved ?? [],
        not_in_voice: data.not_in_voice ?? [],
        not_moved: data.not_moved ?? [],
      });
      break;
  }
}

/** One bot event, inside its tenant (the bus sets it). */
export async function handleBotEvent(deps: AppDeps, event: Event): Promise<void> {
  if (!ANSWERS.has(event.type)) return;
  const ref = event.data.ref as Data | undefined;
  if (ref?.module !== "matches" || typeof ref.id !== "string") return;
  const id = ref.id;
  await deps.db.tenant(async (c) => {
    const { rows } = await c.query(`SELECT run_id FROM matches_requests WHERE id = $1`, [id]);
    const run = (rows[0] as { run_id: string } | undefined)?.run_id;
    if (run !== undefined) {
      await onRun(deps, c, run, BOT, (w) => apply(w, event.type, id, event.data));
      return;
    }
    // The backstop answers no request: its `ref` names the run (contracts/bot.md, Match voice).
    if (event.type !== "bot.voice_channels.removed" || event.data.reason !== "backstop") return;
    const found = await c.query(`SELECT 1 FROM matches_runs WHERE id = $1`, [id]);
    if (found.rows.length === 0) return;
    await onRun(deps, c, id, BOT, async (w) => {
      const ids = await forget(w, event.data);
      // Delivered again, it finds nothing left: the run's revision stays.
      if (w.r.rooms.some((r) => ids.includes(r.channel_id))) w.touch();
    });
  });
  await deps.outbox.flush();
}
