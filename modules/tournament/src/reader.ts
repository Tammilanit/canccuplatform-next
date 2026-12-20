/**
 * The score-screen reader (design section 7, D21): a score screen in, a draft of placements, names
 * and per-player stats out, which the game master then checks. The second user of pizza's reader
 * pattern (modules/pizza/src/reader.ts; contracts/pizza.md, The AI reader), copied rather than
 * shared: the step plan moves it to the kit with its third user. CI uses `FakeReader` and never
 * calls the provider.
 */
import { KitError } from "@lanstage/kit";
import type { ErrorBody } from "@lanstage/kit";
import type { ScreenRead } from "./scoring-sheet.js";

/** What one read used: the read log's tokens and so its cost. */
export interface ReadUsage {
  input_tokens: number;
  output_tokens: number;
}

export interface Reader {
  /** `game` is the game's name only, so the model knows which score screen it looks at. */
  scoreScreen(
    image: Buffer,
    type: string,
    game: string,
  ): Promise<{ reading: ScreenRead; usage: ReadUsage }>;
}

/** A reader for the event's provider key. */
export type ReaderFor = (apiKey: string) => Reader;

/** One screen: pizza's one-page wait (50 s); a slow provider never holds the page longer. */
export const READ_TIMEOUT_MS = 50_000;

export const PROVIDER = { id: "anthropic", name: "Anthropic", model: "Claude Haiku 5.5" } as const;

/**
 * The model's prices in micro-dollars per token, as pizza's: Claude Haiku 5.5 at $0.10 per million
 * tokens in and $0.50 out. Change with the model.
 */
const MICRO_USD_PER_TOKEN = { input: 0.1, output: 0.5 } as const;

/** What a read cost, rounded up so a paid read never shows as free. */
export const costMicroUsd = (u: ReadUsage): number =>
  Math.ceil(
    u.input_tokens * MICRO_USD_PER_TOKEN.input + u.output_tokens * MICRO_USD_PER_TOKEN.output,
  );

/** Why a read gave nothing; `unreadable` and `declined` are the model's answers, the rest not. */
export type ReadReason =
  | "timeout"
  | "service_down"
  | "rate_limited"
  | "out_of_credit"
  | "declined"
  | "unreadable"
  | "failed";

const MESSAGES: Record<ReadReason, string> = {
  timeout: "The reader took too long. Try again, or score by hand.",
  service_down: "The reader's service is down. Try again, or score by hand.",
  rate_limited: "The reader is busy. Try again shortly.",
  out_of_credit: "The reader's account is out of credit or over its limit. Score by hand.",
  declined: "The reader would not read this picture. Score by hand.",
  unreadable: "The reader could not read this picture. Take it again, or score by hand.",
  failed: "The reader did not answer. Score by hand.",
};

/** 502 `reader_failed` with its `reason` (and, when rate limited, `retry_after_s`), as pizza's. */
export class ReaderFailed extends KitError {
  readonly reason: ReadReason;
  readonly retryAfterS: number | null;
  /** What the model used before it gave nothing; null when the provider never answered. */
  readonly usage: ReadUsage | null;

  constructor(
    reason: ReadReason = "failed",
    o: { message?: string; retryAfterS?: number; usage?: ReadUsage } = {},
  ) {
    super(o.message ?? MESSAGES[reason], { status: 502, code: "reader_failed" });
    this.reason = reason;
    this.retryAfterS = o.retryAfterS ?? null;
    this.usage = o.usage ?? null;
  }

  override toBody(): ErrorBody {
    const error = { ...super.toBody().error, reason: this.reason };
    return {
      error: this.retryAfterS === null ? error : { ...error, retry_after_s: this.retryAfterS },
    } as ErrorBody;
  }
}

/** The provider refused the key: the reader stops until a key is set again. */
export class ReaderKeyRejected extends KitError {
  constructor() {
    super("The reader's API key was refused. Set a new one on the tournament's settings.", {
      status: 502,
      code: "reader_key_rejected",
    });
  }
}
