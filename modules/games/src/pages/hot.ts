/**
 * The Hot games tab (`/games/crew/hot`, #1266, O2, the pack's sheet 06): the surge settings, read
 * and saved through admin's settings API as the person (admin checks, audits and announces the
 * change), with the last 24 hours replayed under the settings being tried before they are saved.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { AdminUnavailable, KitError } from "@lanstage/kit";
import type { AppDeps } from "../http.js";
import { hotBody } from "./hot-views.js";
import type { Preview, Tried } from "./hot-views.js";
import { PREFIX, formText, gamesPage, missingRight, pageCtx, viaApi } from "./crew-kit.js";

const PATH = "/api/admin/settings/games";
type Values = Record<string, unknown>;
type Q = Record<string, string | string[] | undefined>;

/** The contract's defaults (contracts/games.md, Settings). */
export const DEFAULTS: Tried = { surges: true, threshold: 4, rise: "2", cooldown: 15 };
const RISES = ["off", "2", "4"];

const asPerson = (request: FastifyRequest) => ({
  headers: {
    cookie: request.headers.cookie ?? "",
    host: request.headers.host ?? "",
    ...(typeof request.headers["x-forwarded-for"] === "string"
      ? { "x-forwarded-for": request.headers["x-forwarded-for"] }
      : {}),
  },
});

const intIn = (raw: unknown, min: number, max: number): number | null => {
  const n = typeof raw === "number" ? raw : Number(raw);
  return raw !== "" && raw !== undefined && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/**
 * Settings tried over those admin keeps, over the defaults: a value out of bounds falls back to
 * the next, so a bad query shows the event's saved value, not the contract's default.
 */
export function triedOf(values: Values, over: Q = {}): Tried {
  // A repeated field (the switch's hidden "off", then "on" when ticked) counts its last value.
  const last = (k: string) => {
    const v = over[k];
    return Array.isArray(v) ? v.at(-1) : v;
  };
  const int = (k: string, min: number, max: number) =>
    intIn(last(k), min, max) ?? intIn(values[k], min, max);
  const riseOf = (v: unknown) => (typeof v === "string" && RISES.includes(v) ? v : null);
  const on = last("surges");
  const saved = typeof values.surges === "boolean" ? values.surges : DEFAULTS.surges;
  return {
    surges: on === "on" ? true : on === "off" ? false : saved,
    threshold: int("surge_threshold", 2, 500) ?? DEFAULTS.threshold,
    rise: riseOf(last("surge_rise")) ?? riseOf(values.surge_rise) ?? DEFAULTS.rise,
    cooldown: int("surge_cooldown_minutes", 1, 1440) ?? DEFAULTS.cooldown,
  };
}

/** The settings the person may read, or null while admin does not answer. */
async function readSettings(
  deps: AppDeps,
  request: FastifyRequest,
): Promise<{ values: Values; version: number } | null> {
  let r;
  try {
    r = await deps.admin.request("GET", PATH, asPerson(request));
  } catch (err) {
    if (err instanceof AdminUnavailable) return null;
    throw err;
  }
  // The person's own refusal (signed out, the right taken meanwhile) is theirs, not admin failing.
  if (r.status === 401 || r.status === 403) {
    const e = (r.body as { error?: { code?: string; message?: string } } | undefined)?.error;
    throw new KitError(e?.message ?? "Admin refused the settings.", {
      status: r.status,
      code: e?.code ?? "missing_right",
    });
  }
  // Nothing saved yet: admin keeps no games settings for the event, so the defaults show.
  if (r.status === 404) return { values: {}, version: 0 };
  if (r.status >= 400) return null;
  const b = r.body as { values?: Values; settings_version?: number };
  return { values: b.values ?? {}, version: b.settings_version ?? 0 };
}

export function hotPages(app: FastifyInstance, deps: AppDeps): void {
  app.get<{ Querystring: Q }>("/crew/hot", async (request, reply) => {
    const c = await pageCtx(deps, request);
    if (!c.can.settingsRead) throw missingRight();
    const read = await readSettings(deps, request);
    const saved = triedOf(read?.values ?? {});
    const tried = triedOf(read?.values ?? {}, request.query);
    let preview: Preview | "unread" | null = null;
    if (c.can.moderate && read !== null) {
      const q = new URLSearchParams({
        threshold: String(tried.threshold),
        rise: tried.rise,
        cooldown_minutes: String(tried.cooldown),
      });
      const a = await viaApi(app, request, "GET", `/api/games/surges/preview?${q.toString()}`);
      preview = a.status < 400 ? (a.body as unknown as Preview) : "unread";
    }
    return gamesPage(request, reply, deps, c, {
      title: "Games",
      description: "What people play on the event's Discord. Only games Discord knows are counted.",
      tab: "hot",
      body: hotBody({
        tried,
        unsaved:
          tried.surges !== saved.surges ||
          tried.threshold !== saved.threshold ||
          tried.rise !== saved.rise ||
          tried.cooldown !== saved.cooldown,
        version: read?.version ?? null,
        write: c.can.settingsWrite && c.t.status !== "archived",
        preview,
        zone: c.t.time_zone,
      }),
    });
  });

  app.post("/crew/hot", async (request, reply) => {
    const c = await pageCtx(deps, request);
    if (!c.can.settingsWrite) throw missingRight();
    const fail = (message: string) =>
      reply.redirect(`${PREFIX}crew/hot?error=${encodeURIComponent(message)}`, 303);
    const read = await readSettings(deps, request);
    if (read === null) return fail("The settings can't be read right now. Try again in a minute.");
    const form = (request.body ?? {}) as Record<string, unknown>;
    const now = triedOf(read.values);
    const next = triedOf(read.values, {
      surge_threshold: formText(request, "surge_threshold") || undefined,
      surge_rise: formText(request, "surge_rise") || undefined,
      surge_cooldown_minutes: formText(request, "surge_cooldown_minutes") || undefined,
    });
    // The switch sends "off" from its hidden field and "on" after it when it is on: the last wins.
    const surges = "surges" in form ? formText(request, "surges") === "on" : now.surges;
    let r;
    try {
      r = await deps.admin.request("PUT", PATH, {
        ...asPerson(request),
        json: {
          settings_version: Number(formText(request, "settings_version")),
          values: {
            ...read.values,
            surges,
            surge_threshold: next.threshold,
            surge_rise: next.rise,
            surge_cooldown_minutes: next.cooldown,
          },
        },
      });
    } catch (err) {
      if (err instanceof AdminUnavailable)
        return fail("Admin didn't answer. Try again in a minute.");
      throw err;
    }
    if (r.status === 409 && (r.body as { error?: { code?: string } } | undefined)?.error?.code === "version_conflict")
      return fail("Someone saved meanwhile: the page shows their settings now."); // prettier-ignore
    if (r.status >= 400)
      return fail((r.body as { error?: { message?: string } } | undefined)?.error?.message ?? "That did not work."); // prettier-ignore
    return reply.redirect(`${PREFIX}crew/hot?done=${encodeURIComponent("Hot games settings saved.")}`, 303); // prettier-ignore
  });
}
