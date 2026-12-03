/**
 * A fake bot for the run's Discord work: it reads the `matches.run.*_requested` events the run
 * sent and answers each as contracts/matches.md says the bot does (#129 builds the real one).
 * TS has no fake bot in the kit (kit-py's fake Discord is a REST and gateway double), so this one
 * answers on the bus's terms: the bot's events, delivered to matches' consumer in their tenant.
 */
import type { Event } from "@canccu/kit";
import { deliverAs, tenantEvent } from "@canccu/kit/testing";
import { handleBotEvent } from "../src/answers.js";
import type { World } from "./helpers.js";

interface Person {
  user_id: string | null;
  discord_user_id: string | null;
  name: string;
}

export class FakeBot {
  private seen = new Set<string>();
  private channel = 0;
  /** People in voice now, by Discord id: who the bot can move and whom the roster sees. */
  inVoice = new Map<string, Person>();
  /** Someone in the lobby who never signed up. */
  strangers: Person[] = [];
  /** The DMs it sent: the urgent "where to go" to people not in voice. */
  dms: { person: Person; to: unknown }[] = [];
  answered: string[] = [];

  constructor(private readonly w: World) {}

  private ref(e: Event) {
    return { module: "matches", id: e.data.request_id as string };
  }

  private async send(type: string, data: Record<string, unknown>, tenant = "demo") {
    const event = tenantEvent(tenant, type, data);
    await deliverAs((x) => handleBotEvent(this.w.deps, x), event);
  }

  /** Answers every request it has not answered yet, in the order they were sent. */
  async answer(tenant = "demo"): Promise<void> {
    for (const e of this.w.events(tenant)) {
      if (this.seen.has(e.id) || !e.type.endsWith("_requested")) continue;
      this.seen.add(e.id);
      this.answered.push(e.type);
      const ref = this.ref(e);
      switch (e.type) {
        case "matches.run.rooms_requested": {
          const rooms = e.data.rooms as { name: string; team_id: string | null }[];
          await this.send(
            "bot.voice_channels.created",
            {
              ref,
              channels: rooms.map((r) => ({
                channel_id: `3000000000000${String(++this.channel).padStart(5, "0")}`,
                name: r.name,
                team_id: r.team_id,
              })),
            },
            tenant,
          );
          break;
        }
        case "matches.run.moves_requested": {
          const moves = e.data.moves as { person: Person; to: unknown }[];
          const moved = moves.filter((m) => this.inVoice.has(m.person.discord_user_id ?? ""));
          const absent = moves.filter((m) => !this.inVoice.has(m.person.discord_user_id ?? ""));
          if (e.data.urgent === true) for (const m of absent) this.dms.push(m);
          await this.send(
            "bot.voice_members.moved",
            { ref, moved: moved.map((m) => m.person), not_in_voice: absent.map((m) => m.person) },
            tenant,
          );
          break;
        }
        case "matches.run.roster_requested": {
          const channels = e.data.channels as {
            channel_id: string | null;
            team_id: string | null;
          }[];
          const first = channels[0];
          await this.send(
            "bot.voice_roster.captured",
            {
              ref,
              captured_at: this.w.now.toISOString(),
              channels: [
                {
                  channel_id: first?.channel_id ?? null,
                  team_id: first?.team_id ?? null,
                  members: [...this.inVoice.values(), ...this.strangers].map((p) => ({
                    ...p,
                    dwell_seconds: 600,
                  })),
                },
              ],
            },
            tenant,
          );
          break;
        }
      }
    }
  }
}
