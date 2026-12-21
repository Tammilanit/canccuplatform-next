/** What the container closes on SIGTERM or SIGINT, in this order (main.ts). */
export interface Closing {
  timers: ReturnType<typeof setInterval>[];
  app: { close(): Promise<unknown> };
  /** The event loops' closes: each waits out its blocking read (5 s). */
  loops: (() => Promise<unknown>)[];
  /** The stores and the pool the loops read from. */
  rest: (() => Promise<unknown>)[];
  graceMs: number;
}

export async function shutdown({ timers, app, loops, rest, graceMs }: Closing): Promise<void> {
  for (const t of timers) clearInterval(t);
  await app.close();
  // The loops stop first: closed, a read that fails as its connection quits logs nothing. Their
  // close waits out the blocking read, so the grace below bounds it with the rest.
  const stopping = loops.map((close) => close());
  // A dependency that is down may never answer; do not let it hold the exit.
  const grace = new Promise((resolve) => setTimeout(resolve, graceMs).unref());
  await Promise.race([Promise.allSettled([...stopping, ...rest.map((close) => close())]), grace]);
}
