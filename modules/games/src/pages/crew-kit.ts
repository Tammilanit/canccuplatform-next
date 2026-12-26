/**
 * What the organiser's Games page shares (#1266, G6; the hub's Games pages share kit.ts, whose
 * static route serves this page's files too): the organiser shell, who may do what, refusals in
 * words, and actions that run through the games API itself (as Tournament's and pizza's pages
 * do), so a page action has the API's rights, audit and events and nothing of its own.
 */
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  KitError,
  NotSignedIn,
  checkAdminAccess,
  eventPageCsp,
  mayReadSettings,
  mayWriteSettings,
  newNonce,
} from "@lanstage/kit";
import type { Session, TenantContext } from "@lanstage/kit";
import { errorTitle, errorView, html, notice, shellPage } from "@lanstage/ui";
import type { EventInfo, Html, Slot, Tab } from "@lanstage/ui";
import { IGNORE, MODERATE, NOTES, caller, checkOn } from "../http.js";
import type { AppDeps } from "../http.js";
import { PREFIX, SIGN_IN } from "./kit.js";

export { PREFIX, SIGN_IN };

/** What the person may do here; the page draws only that (a crew preset sees a narrow page). */
export interface Can {
  moderate: boolean;
  ignore: boolean;
  notes: boolean;
  settingsRead: boolean;
  settingsWrite: boolean;
}

export interface PageCtx {
  session: Session;
  t: TenantContext;
  can: Can;
}

export function canOf(rights: ReadonlySet<string>): Can {
  const moderate = rights.has(MODERATE);
  // The kit's rule, as admin's settings API checks it (#746): organisers and the games lead
  // change the settings, the games' other crew see them read-only.
  return {
    moderate,
    ignore: moderate || rights.has(IGNORE),
    notes: rights.has(NOTES),
    settingsRead: mayReadSettings(rights, "games"),
    settingsWrite: mayWriteSettings(rights, "games"),
  };
}

export const missingRight = (): KitError =>
  new KitError("missing right", { status: 403, code: "missing_right" });

/** The signed-in organiser or crew member with any of the page's rights; a guest signs in. */
export async function pageCtx(deps: AppDeps, request: FastifyRequest): Promise<PageCtx> {
  const t = checkOn(request);
  const session = await caller(deps, request);
  if (session === null) throw new NotSignedIn("sign in first");
  const can = canOf(session.rights);
  if (!can.moderate && !can.ignore && !can.notes && !can.settingsRead) throw missingRight();
  // As the API's crew(): a crew right counts only where admin may be reached.
  checkAdminAccess(t, request.ip);
  return { session, t, can };
}

export async function eventOf(
  request: FastifyRequest,
  deps: AppDeps,
): Promise<EventInfo | undefined> {
  const e = await deps.tenants
    .event(request.headers.host, request.headers.cookie)
    .catch(() => null);
  if (!e) return undefined;
  return {
    name: e.name,
    status: e.status,
    timeZone: e.time_zone ?? "UTC",
    startsAt: e.starts_at,
    endsAt: e.ends_at,
    venue: e.venue?.name,
    shortName: e.short_name,
    description: e.description,
    off: e.modules_off,
  };
}

function send(
  request: FastifyRequest,
  reply: FastifyReply,
  doc: Html,
  status: number,
  nonce: string,
) {
  return reply
    .type("text/html; charset=utf-8")
    .header("content-security-policy", eventPageCsp(nonce, request.hostname, { page: "admin" }))
    .header("cache-control", "no-store")
    .header("x-content-type-options", "nosniff")
    .status(status)
    .send(doc.toString());
}

export type GamesTab = "games" | "hot";

const tabs = (c: PageCtx, current: GamesTab): Tab[] =>
  (
    [
      ["games", `${PREFIX}crew`, "Games", true],
      ["hot", `${PREFIX}crew/hot`, "Hot games", c.can.settingsRead],
    ] as const
  )
    .filter(([, , , may]) => may)
    .map(([id, href, label]) => ({ href, label, current: id === current }));

/** A page in the shell: Run the event → Games. */
export async function gamesPage(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: AppDeps,
  c: PageCtx,
  o: {
    title: string;
    body: Slot;
    description: Slot;
    tab?: GamesTab;
    crumb?: { href: string; label: string };
    narrow?: boolean;
  },
): Promise<FastifyReply> {
  const nonce = newNonce();
  const archived =
    c.t.status === "archived"
      ? notice({ kind: "warn", title: "This event is archived", text: "Games can be read; nothing can be changed." }) // prettier-ignore
      : "";
  const doc = shellPage({
    title: o.title,
    nonce,
    surface: "admin",
    cssHref: `${PREFIX}static/ui.css`,
    head: html`<link rel="stylesheet" href="${PREFIX}static/games-crew.css" />
      <link rel="stylesheet" href="${PREFIX}static/games-hot.css" />
      <script src="${PREFIX}static/games.js" defer></script>`,
    event: await eventOf(request, deps),
    session: { userName: c.session.userName, rights: c.session.rights, look: c.session.look },
    current: "games",
    description: o.description,
    width: o.narrow === true ? "narrow" : "wide",
    ...(o.crumb === undefined ? {} : { crumb: o.crumb }),
    ...(o.tab === undefined ? {} : { tabs: tabs(c, o.tab) }),
    body: html`${archived}${notices(request)}${o.body}`,
  });
  return send(request, reply, doc, 200, nonce);
}

/** `?done=` and `?error=` from a form's redirect, as a notice at the top. */
function notices(request: FastifyRequest): Slot {
  const q = request.query as { done?: string; error?: string };
  if (typeof q.error === "string" && q.error !== "")
    return notice({ kind: "down", title: "That did not work", text: q.error });
  if (typeof q.done === "string" && q.done !== "") return notice({ kind: "ok", title: q.done });
  return "";
}

/**
 * The page's error: the module's own refusal as it is; Fastify's own 4xx (a form too large, of a
 * type no route takes, or unreadable) as a refusal in words; anything else a failure.
 */
function pageErrorOf(err: FastifyError): { status: number; code: string; message: string } {
  if (err instanceof KitError) return { status: err.status, code: err.code, message: err.message };
  const status = err.statusCode ?? 500;
  if (status >= 400 && status < 500)
    return {
      status,
      code: "invalid_request",
      message: status === 413 ? "That form was too large to send." : "That form could not be read.",
    };
  return { status: 500, code: "internal", message: "" };
}

/** Pages answer pages: sign in when signed out, and a refusal in words. */
export function pageErrors(scope: FastifyInstance, deps: AppDeps): void {
  scope.setErrorHandler(async (err: FastifyError, request, reply) => {
    const here = `${PREFIX}${request.url.replace(/^\//, "")}`;
    // A form's address has no page to come back to: the Games page has.
    const back = request.method === "GET" ? here : `${PREFIX}crew`;
    if (err instanceof NotSignedIn)
      return reply.redirect(`${SIGN_IN}?next=${encodeURIComponent(back)}`, 303);
    const pageErr = pageErrorOf(err);
    if (pageErr.status < 500)
      deps.log.info({ code: pageErr.code, msg: err.message }, "a games page was refused");
    else deps.log.error({ err }, "a games page failed");
    const session = await caller(deps, request).catch(() => null);
    const viewer =
      session === null
        ? undefined
        : { userName: session.userName, rights: session.rights, look: session.look };
    const nonce = newNonce();
    const doc = shellPage({
      title: errorTitle(pageErr),
      nonce,
      cssHref: `${PREFIX}static/ui.css`,
      event: await eventOf(request, deps),
      ...(viewer === undefined ? {} : { session: viewer }),
      plain: true,
      description: "",
      body: errorView(pageErr, {
        ...(viewer === undefined ? {} : { session: viewer }),
        page: "Games",
        ...(request.method === "GET" ? { retry: here } : {}),
        back: { href: `${PREFIX}crew`, label: "Back to Games" },
      }),
    });
    return send(request, reply, doc, pageErr.status, nonce);
  });
}

export interface ApiAnswer {
  status: number;
  body: Record<string, unknown>;
}

/** A page's action, sent on to this module's API as the same person on the same event. */
export async function viaApi(
  app: FastifyInstance,
  request: FastifyRequest,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
  type = "application/json",
): Promise<ApiAnswer> {
  const fwd = request.headers["x-forwarded-for"];
  const res = await app.inject({
    method,
    url,
    remoteAddress: request.ip,
    headers: {
      host: request.headers.host ?? "",
      cookie: request.headers.cookie ?? "",
      ...(payload === undefined ? {} : { "content-type": type }),
      ...(fwd === undefined ? {} : { "x-forwarded-for": fwd }),
    },
    ...(payload === undefined
      ? {}
      : { payload: Buffer.isBuffer(payload) ? payload : JSON.stringify(payload) }),
  });
  const body =
    res.headers["content-type"]?.toString().startsWith("application/json") === true
      ? (JSON.parse(res.body) as Record<string, unknown>)
      : {};
  return { status: res.statusCode, body };
}

/** The API's answer, or the error a page shows in words. */
export function must(a: ApiAnswer): Record<string, unknown> {
  if (a.status < 400) return a.body;
  const e = (a.body.error ?? {}) as { code?: string; message?: string };
  throw new KitError(e.message ?? "That did not work.", {
    status: a.status,
    code: e.code ?? "failed",
  });
}

/** The refusal's words, for a notice. */
export const refusal = (a: ApiAnswer): string =>
  ((a.body.error as { message?: string } | undefined)?.message ?? "That did not work.").replace(
    /`/g,
    "",
  );

/** Back to a page after a form, with the API's refusal or a word of success as its notice. */
export function back(
  reply: FastifyReply,
  path: string,
  a?: ApiAnswer,
  done?: string,
): FastifyReply {
  const sep = path.includes("?") ? "&" : "?";
  const refused = a !== undefined && a.status >= 400;
  const tail = refused
    ? `${sep}error=${encodeURIComponent(refusal(a))}`
    : done === undefined
      ? ""
      : `${sep}done=${encodeURIComponent(done)}`;
  return reply.redirect(`${PREFIX}${path}${tail}`, 303);
}

/** A form's text field (trimmed), or "" when it is missing. */
export function formText(request: FastifyRequest, name: string): string {
  const v = ((request.body ?? {}) as Record<string, unknown>)[name];
  const one: unknown = Array.isArray(v) ? (v as unknown[]).at(-1) : v;
  return typeof one === "string" ? one.trim() : "";
}
