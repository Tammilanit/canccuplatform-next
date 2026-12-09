/** Request bodies: Fastify parses JSON but checks no shape, so each field is read here. */
import type { FastifyRequest } from "fastify";
import { invalid } from "./errors.js";
import type { Person } from "./types.js";

export type Body = Record<string, unknown>;

export function body(request: FastifyRequest): Body {
  const value: unknown = request.body ?? {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid("body", "must be a JSON object");
  }
  return value as Body;
}

export function str(b: Body, field: string, o: { max?: number; optional?: boolean } = {}) {
  const v = b[field];
  if (v === undefined && o.optional === true) return undefined;
  if (typeof v !== "string" || v.trim() === "" || v.length > (o.max ?? 200)) {
    throw invalid(field, `must be text of 1 to ${o.max ?? 200} characters`);
  }
  return v.trim();
}

export function nullableStr(b: Body, field: string, max = 200): string | null | undefined {
  const v = b[field];
  if (v === undefined || v === null) return v;
  return str(b, field, { max });
}

/**
 * A link pages show to people (an `href`), so https only: `javascript:` or `data:` there would run
 * in the page, and http would send a player to a page anyone on the way can change.
 */
export function httpsLink(b: Body, field: string, max: number): string | null | undefined {
  const v = nullableStr(b, field, max);
  if (v === undefined || v === null) return v;
  let url: URL | null = null;
  try {
    url = new URL(v);
  } catch {
    // Not a link at all: refused below with the same words.
  }
  if (url?.protocol !== "https:" || url.hostname === "")
    throw invalid(field, "must be an https link");
  // The normalised form: a stored "Https:host/x" would miss notify's startswith("https://") and
  // resolve as a relative href on the pages.
  return url.href;
}

export function int(b: Body, field: string, min: number, max: number, fallback?: number): number {
  const v = b[field] ?? fallback;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw invalid(field, `must be a whole number from ${min} to ${max}`);
  }
  return v;
}

/** Without a `fallback` the field is required: a body without it is refused (400). */
export function bool(b: Body, field: string, fallback?: boolean): boolean {
  const v = b[field] ?? fallback;
  if (typeof v !== "boolean") throw invalid(field, "must be true or false");
  return v;
}

/** Without a `fallback` the field is required: a body without it is refused (400). */
export function oneOf<T extends string>(
  b: Body,
  field: string,
  values: readonly T[],
  fallback?: T,
): T {
  const v = b[field] ?? fallback;
  if (typeof v !== "string" || !(values as readonly string[]).includes(v)) {
    throw invalid(field, `must be one of ${values.join(", ")}`);
  }
  return v as T;
}

/** A time as RFC 3339 text; `null` passes when the field may be cleared. */
export function time(b: Body, field: string, o: { optional?: boolean; nullable?: boolean } = {}) {
  const v = b[field];
  if (v === undefined && o.optional === true) return undefined;
  if (v === null && o.nullable === true) return null;
  const d = typeof v === "string" ? new Date(v) : null;
  if (d === null || Number.isNaN(d.getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(v as string)) {
    throw invalid(field, "must be a time (RFC 3339)");
  }
  return d;
}

export function idList(b: Body, field: string, max = 200): string[] {
  const v = b[field];
  if (!Array.isArray(v) || v.length > max || !v.every((x) => typeof x === "string")) {
    throw invalid(field, `must be a list of at most ${max} ids`);
  }
  if (new Set(v).size !== v.length) throw invalid(field, "must not repeat an id");
  return v;
}

const DISCORD_ID = /^[0-9]{5,25}$/;

/** A Person as callers send it: a name, and a user id or a Discord id (contracts/events.md). */
export function person(value: unknown, field: string): Person {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid(field, "must be a person object");
  }
  const p = value as Body;
  const name = str(p, "name", { max: 100 });
  const user_id = nullableStr(p, "user_id", 100) ?? null;
  const discord_user_id = nullableStr(p, "discord_user_id", 25) ?? null;
  if (discord_user_id !== null && !DISCORD_ID.test(discord_user_id)) {
    throw invalid(`${field}.discord_user_id`, "must be a Discord id");
  }
  if (user_id === null && discord_user_id === null) {
    throw invalid(field, "needs a user_id or a discord_user_id");
  }
  return { user_id, discord_user_id, name: name ?? "" };
}
