/**
 * Matches' readers of other modules' events. A blocking XREAD holds its connection until it
 * returns, so a read waits behind every other read on the same connection, up to its block
 * (#1675). So each reader has its own connection: the event's streams, the bot's answers and its
 * admin settings in one read, and the platform's streams in another.
 */
import { Bus, type Handler, type Logger, type StreamStore } from "@lanstage/kit";

export interface Readers {
  /** The platform streams: tenants and admin (rights). */
  platform: Handler;
  /** The bot's answers to the runs' requests, on each event's own bot stream. */
  bot: Handler;
  /** The event's admin settings (its language). */
  admin: Handler;
}

/** Starts the readers on connections from `connect`; `close` stops them and closes those. */
export function listen(
  connect: () => StreamStore,
  readers: Readers,
  log?: Logger,
): { close: () => Promise<void> } {
  const stores = [connect(), connect()] as const;
  const [platform, tenants] = stores.map((s) => new Bus(s, "matches", log)) as [Bus, Bus];
  const subs = [
    platform.subscribe(["tenants", "admin"], readers.platform),
    tenants.subscribeTenants(["bot", "admin"], (event) =>
      event.source === "bot" ? readers.bot(event) : readers.admin(event),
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
