/**
 * The bot's Finals read for the Finals rules (#1723; contracts/finals.md, The internal read):
 * `GET /internal/bot/finals`, as the module `moments`. It answers null while Finals is off at the
 * event (or the app has been silent 10 minutes) and undefined when the bot does not answer, so a
 * slow bot ends no card and starts one on the rules' own times.
 */
import type { ServiceIdentity } from "@lanstage/kit";
import type { FinalsNow, FinalsNowReader } from "./rules-finals.js";

const READ_TIMEOUT_MS = 1500;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The answer's body as far as the rules read it; anything else is no answer. */
export function finalsNowOf(body: unknown): FinalsNow | null | undefined {
  if (!isObject(body) || !("finals" in body)) return undefined;
  const f = body.finals;
  if (f === null) return null;
  if (!isObject(f) || !isObject(f.season)) return undefined;
  const { id, state } = f.season;
  if (typeof id !== "string" || typeof state !== "string") return undefined;
  return { season: { id, state }, screens: isObject(f.screens) ? f.screens : {} };
}

export function httpFinals(
  url: string,
  service: ServiceIdentity,
  fetchFn: typeof fetch = fetch,
): FinalsNowReader {
  return async (tenantId) => {
    const res = await fetchFn(
      `${url.replace(/\/+$/, "")}/internal/bot/finals?tenant_id=${encodeURIComponent(tenantId)}`,
      { headers: service.headers("bot"), signal: AbortSignal.timeout(READ_TIMEOUT_MS) },
    ).catch(() => null);
    if (res === null || !res.ok) return undefined;
    return finalsNowOf(await res.json().catch(() => undefined));
  };
}
