/** The module's error answers (contracts/tournament.md, Errors). */
import { KitError } from "@lanstage/kit";

export const notFound = (what: string): KitError =>
  new KitError(`No such ${what}.`, { status: 404, code: "not_found" });

export const invalid = (field: string, message: string): KitError =>
  new KitError(`${field}: ${message}`, { status: 400, code: "invalid_request" });

/** A write a session's state refuses: the code says which rule (contracts/tournament.md, Errors). */
export const conflict = (code: string, message: string): KitError =>
  new KitError(message, { status: 409, code });

/** The run in matches could not be reached or refused the owner: nothing here was changed. */
export const matchesUnavailable = (detail: string): KitError =>
  new KitError(`The session's run could not be reached: ${detail}`, {
    status: 502,
    code: "matches_unavailable",
  });
