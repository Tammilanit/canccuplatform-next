/**
 * The 1 s tick of a countdown or a clock (#1100). A free-running `setInterval` whose phase sits
 * near a whole second lets timer jitter put one tick just before a second's change and the next
 * just after the following one: the shown value jumps 2 s, then holds. This tick reads its clock
 * each time and runs again at the next whole second of it, so each second shows once. No margin
 * after the second is needed: a timer that fires early finds the old second still running and
 * comes back for the rest of it, and a late one is a second's change shown late, never skipped.
 * The wait is rounded up, as a timer drops a fraction of a millisecond: with a clock at x.5 ms
 * every tick would fire just before its second, then again just after it (#1122).
 */

/**
 * Run `run` at every whole second of `clock` (the time whose seconds change what is shown: the
 * server's for a clock, the time left for a countdown), until the returned stop.
 */
export function secondTick(clock: () => number, run: () => void): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = (): void => {
    const intoSecond = ((clock() % 1000) + 1000) % 1000;
    timer = setTimeout(
      () => {
        // A tick that throws (a malformed theme tree) must not stop the clock for good.
        try {
          run();
        } finally {
          if (!stopped) next();
        }
      },
      Math.ceil(1000 - intoSecond),
    );
  };
  next();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
