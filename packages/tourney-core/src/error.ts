export type ErrorCode =
  | "unknown_round"
  | "wrong_count"
  | "duplicate"
  | "not_in_game"
  | "wrong_entrants"
  | "missing_entrants"
  | "bad_format";

/** Thrown by the engine. The message is finals-core v1's English where v1 had one, fit for an admin. */
export class TourneyError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "TourneyError";
    this.code = code;
  }
}
