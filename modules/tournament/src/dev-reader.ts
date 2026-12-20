/**
 * The dev reader (`LANSTAGE_TOURNAMENT_READER=fake`, dev only; test harness H3, #1040): a score
 * screen the test run drew reads as the run registered it, by the SHA-256 of its stored copy
 * (`tournament_dev_readings`). Any other picture goes to the real reader with the event's key, or
 * is unreadable when no key is set, so the PO's dev server reads without a provider key at all.
 */
import { createHash } from "node:crypto";
import type { SqlClient } from "@lanstage/kit";
import type { Db } from "./db.js";
import { FAKE_USAGE } from "./fake-reader.js";
import { ReaderFailed } from "./reader.js";
import type { Reader, ReaderFor } from "./reader.js";
import type { ScreenRead } from "./scoring-sheet.js";

export const shotHash = (stored: Buffer): string =>
  createHash("sha256").update(stored).digest("hex");

/** What a stored score screen should read as; `reading` null: it was drawn unreadable. */
export async function registerShot(
  c: SqlClient,
  stored: Buffer,
  sessionId: string,
  reading: ScreenRead | null,
): Promise<void> {
  await c.query(
    `INSERT INTO tournament_dev_readings (sha256, session_id, reading) VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, sha256) DO UPDATE SET session_id = EXCLUDED.session_id, reading = EXCLUDED.reading`,
    [shotHash(stored), sessionId, reading === null ? null : JSON.stringify(reading)],
  );
}

export class DevReader {
  constructor(
    private readonly db: Db,
    private readonly real: ReaderFor,
  ) {}

  /** The registered reading, or the fallback for a picture the run never drew. */
  private reader(fallback: Reader["scoreScreen"]): Reader {
    return {
      scoreScreen: async (image, type, game) => {
        const found = await this.db.tenant(async (c) => {
          const { rows } = await c.query(
            `SELECT reading FROM tournament_dev_readings WHERE sha256 = $1`,
            [shotHash(image)],
          );
          return rows[0] as { reading: ScreenRead | null } | undefined;
        });
        if (found === undefined) return fallback(image, type, game);
        if (found.reading === null) throw new ReaderFailed("unreadable", { usage: FAKE_USAGE });
        return { reading: found.reading, usage: FAKE_USAGE };
      },
    };
  }

  /** With the event's key: an unknown picture is the real reader's. */
  for: ReaderFor = (key) => {
    const real = this.real(key);
    return this.reader((image, type, game) => real.scoreScreen(image, type, game));
  };

  /** Without a key: an unknown picture is unreadable, and no provider is called. */
  readonly keyless: Reader = this.reader(() =>
    Promise.reject(
      new ReaderFailed("unreadable", {
        message: "Not a screenshot the test run drew, and no reader key is set: score by hand.",
      }),
    ),
  );
}
