/**
 * A reader that calls no provider: the tests and the CI stack (`LANSTAGE_TOURNAMENT_READER=demo`,
 * dev only) read with it. It answers a demo score screen, or the test's own, and keeps what it was
 * sent, so a test sees that only the cleaned picture and the game's name left the module.
 */
import type { ReadReason, ReadUsage, Reader } from "./reader.js";
import { ReaderFailed, ReaderKeyRejected } from "./reader.js";
import type { ScreenRead } from "./scoring-sheet.js";

/** What a fake read "used", so the read log has a cost to show. */
export const FAKE_USAGE: ReadUsage = { input_tokens: 1600, output_tokens: 400 };

const ANSWERED: ReadonlySet<ReadReason> = new Set(["unreadable", "declined"]);

/** The demo cup's score screen (events/demo): four players, demo names only. */
export const DEMO_SCREEN: ScreenRead = {
  players: [
    { name: "NOVA_x", team: null, place: 1, stats: { kills: 24, deaths: 3 }, unsure: false },
    { name: "kest.rel", team: null, place: 2, stats: { kills: 19, deaths: 6 }, unsure: false },
    { name: "JunoPlays", team: null, place: 3, stats: { kills: 17, deaths: 14 }, unsure: false },
    { name: "P_S1x", team: null, place: 4, stats: { kills: 9, deaths: 9 }, unsure: true },
  ],
  teams: [],
};

export interface Sent {
  key: string;
  type: string;
  game: string;
  bytes: Buffer;
}

export class FakeReader {
  screen: ScreenRead = DEMO_SCREEN;
  fail: ReadReason | "rejected" | null = null;
  readonly sent: Sent[] = [];

  /** A `ReaderFor`: each key gets a reader that answers this fake's current script. */
  for = (key: string): Reader => ({
    scoreScreen: (image, type, game) => {
      this.sent.push({ key, type, game, bytes: image });
      const fail = this.fail;
      if (fail === "rejected") return Promise.reject(new ReaderKeyRejected());
      if (fail !== null)
        return Promise.reject(
          new ReaderFailed(fail, ANSWERED.has(fail) ? { usage: FAKE_USAGE } : {}),
        );
      return Promise.resolve({ reading: structuredClone(this.screen), usage: FAKE_USAGE });
    },
  });
}
