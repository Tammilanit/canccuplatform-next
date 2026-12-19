/** The module's error answers (contracts/matches.md, Errors). */
import { KitError } from "@lanstage/kit";

export const notFound = (what: string): KitError =>
  new KitError(`No such ${what}.`, { status: 404, code: "not_found" });

export const invalid = (field: string, message: string): KitError =>
  new KitError(`${field}: ${message}`, { status: 400, code: "invalid_request" });

/** A write the run's state refuses: the code says which rule (contracts/matches.md, Errors). */
export const conflict = (code: string, message: string): KitError =>
  new KitError(message, { status: 409, code });
