/**
 * The tournament's readers of other modules' events. A blocking XREAD holds its connection until
 * it returns, so a read waits behind every other read on the same connection, up to its block
 * (#1694, as Matches' #1675). So each reader has its own connection: the event's streams (the
 * runs' matches events, the bot's answers and the admin settings) in one read, and the platform's
 * streams in another.
 */
import { Bus, type Handler, type Logger, type StreamStore } from "@lanstage/kit";
import { SEEN_KEEP_MS } from "./derive.js";

export interface Readers {
  /** The platform streams: tenants and admin (rights). */
  platform: Handler;
  /** The runs' events, on each event's own matches stream (design section 12). */
  matches: Handler;
  /** The bot's answers to the runs' moves: who was not in voice at Announce (where-to-go.ts). */
  bot: Handler;
  /** The event's admin settings (its language). */
  admin: Handler;
}

/**
 * Where the event's streams start after a restart: a day back, so what came while the module was
 * down is read. Stream ids begin with their time in ms. The handlers drop an event they have
 * handled by its id (tournament_seen), and keep those ids twice as long as this reads back.
 */
export function replayFrom(now: Date): string {
  return `${now.getTime() - SEEN_KEEP_MS / 2}-0`;
}

/**
 * Starts the readers on connections from `connect`; `close` stops them and closes those. The
 * event's streams start at `replayFrom(now())`, chosen here and not by the caller, so a restart
 * never goes back to `$` and loses what came while the module was down (#1713).
 */
export function listen(
  connect: () => StreamStore,
  readers: Readers,
  options: { now: () => Date; log?: Logger },
): { close: () => Promise<void> } {
  const stores = [connect(), connect()] as const;
  const [platform, tenants] = stores.map((s) => new Bus(s, "tournament", options.log)) as [
    Bus,
    Bus,
  ];
  const subs = [
    platform.subscribe(["tenants", "admin"], readers.platform),
    tenants.subscribeTenants(
      ["matches", "bot", "admin"],
      (event) =>
        event.source === "matches"
          ? readers.matches(event)
          : event.source === "bot"
            ? readers.bot(event)
            : readers.admin(event),
      { fromId: replayFrom(options.now()) },
    ),
  ];
  return {
    close: async () => {
      // Closing the connections ends their reads, so the readers stop without a full block.
      const stopping = subs.map((s) => s.close());
      await Promise.all(stores.map((s) => s.close()));
      await Promise.all(stopping);
    },
  };
}
