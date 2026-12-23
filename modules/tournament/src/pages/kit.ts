/**
 * What the tournament's pages share: the crew's pages in the organiser shell, the player's in the
 * hub's look, the static files, refusals in words, and form posts that run through the API itself
 * (as pizza's and Moments' pages do), so a page action has the API's rights, idempotency and
 * history and nothing of its own. A run's button goes to matches as the person pressing it.
 */
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { KitError, NotSignedIn, checkAdminAccess, eventPageCsp, newNonce } from "@lanstage/kit";
import type { Session } from "@lanstage/kit";
import { attrs, errorTitle, errorView, html, icon, shellPage } from "@lanstage/ui";
import type { EventInfo, Html, Slot, Tab } from "@lanstage/ui";
import { CREW, SETTINGS, SIGN_IN, maybeSignedIn, tenantOf } from "../http.js";
import type { AppDeps } from "../http.js";
import type { AsPerson } from "../matches-client.js";

/** Caddy strips this prefix (handle_path), so the module's own paths start at `/`. */
export const PREFIX = "/tournament/";
const STATIC = new URL("../../static/", import.meta.url);

/** A fresh key in every form, so a form sent twice does nothing twice (E2). */
export const formKey = (): Html =>
  html`<input
    type="hidden"
    name="idempotency_key"
    value="${randomBytes(12).toString("base64url")}"
  />`;

/** A form posting to a page path, with its key; `body` is its fields and its button. */
export const form = (action: string, body: Slot, cls = "trn-form"): Html =>
  html`<form method="post" action="${PREFIX}${action}" class="${cls}">${formKey()}${body}</form>`;

/** One button in its own form: a step, a knob. */
export const press = (
  action: string,
  label: string,
  o: {
    variant?: "primary" | "secondary" | "danger";
    fields?: Record<string, string>;
    disabled?: boolean;
  } = {},
): Html =>
  form(
    action,
    html`${Object.entries(o.fields ?? {}).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}" />`)}<button${attrs(
      {
        class: `lanstage-button lanstage-button--${o.variant ?? "secondary"}`,
        type: "submit",
        disabled: o.disabled,
      },
    )}>${label}</button>`,
    "trn-press",
  );

export interface PageCtx {
  session: Session;
  tenant: string;
  zone: string;
}

/** The signed-in crew member or lead, with the event's zone; signed out goes to sign-in. */
export async function crewCtx(deps: AppDeps, request: FastifyRequest): Promise<PageCtx> {
  const t = tenantOf(request);
  const session = await maybeSignedIn(deps, request);
  if (session === null) throw new NotSignedIn("sign in first");
  if (!session.rights.has(CREW) && !session.rights.has(SETTINGS))
    throw new KitError("missing right", { status: 403, code: "missing_right" });
  // As the API's crew(): a crew right counts only where admin may be reached.
  checkAdminAccess(t, request.ip);
  return { session, tenant: t.tenant_id, zone: t.time_zone };
}

export const isLead = (c: PageCtx): boolean => c.session.rights.has(SETTINGS);

/** The person pressing a crew page's button, as matches will see them. */
export const asPerson = (request: FastifyRequest): AsPerson => ({
  host: request.headers.host ?? "",
  cookie: request.headers.cookie ?? "",
  forwardedFor: request.ips?.length ? request.ips.slice(1).join(", ") || request.ip : request.ip,
});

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
  o: { status: number; page: "admin" | "surface"; nonce: string },
) {
  return reply
    .type("text/html; charset=utf-8")
    .header("content-security-policy", eventPageCsp(o.nonce, request.hostname, { page: o.page }))
    .header("cache-control", "no-store")
    .header("x-content-type-options", "nosniff")
    .status(o.status)
    .send(doc.toString());
}

export type CrewTab = "sessions" | "standings" | "footage" | "settings";

function tabs(c: PageCtx, current: CrewTab): Tab[] {
  const all: [CrewTab, string, string, boolean][] = [
    ["sessions", `${PREFIX}crew`, "Sessions", true],
    ["standings", `${PREFIX}crew/standings`, "Standings and final", true],
    // Short: a phone shows three tabs and "1 more" in its width (packages/ui, tabsNav).
    ["footage", `${PREFIX}crew/footage`, "Clips", true],
    ["settings", `${PREFIX}crew/settings`, "Settings", isLead(c)],
  ];
  return all
    .filter(([, , , may]) => may)
    .map(([id, href, label]) => ({ href, label, current: id === current }));
}

/** A crew page in the shell: Run the event → Tournament. */
export async function crewPage(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: AppDeps,
  c: PageCtx,
  o: {
    title: string;
    tab?: CrewTab;
    body: Slot;
    description: Slot;
    crumb?: { href: string; label: string };
    actions?: Slot;
    wide?: boolean;
    status?: number;
  },
): Promise<FastifyReply> {
  const nonce = newNonce();
  const doc = shellPage({
    title: o.title,
    nonce,
    surface: "admin",
    cssHref: `${PREFIX}static/ui.css`,
    head: html`<link rel="stylesheet" href="${PREFIX}static/tournament.css" /><link
        rel="stylesheet"
        href="${PREFIX}static/card.css"
      /><link rel="stylesheet" href="${PREFIX}static/desk.css" /><link
        rel="stylesheet"
        href="${PREFIX}static/teams.css"
      /><link rel="stylesheet" href="${PREFIX}static/setup.css" /><link
        rel="stylesheet"
        href="${PREFIX}static/settings.css"
      /><link rel="stylesheet" href="${PREFIX}static/format.css" /><link
        rel="stylesheet"
        href="${PREFIX}static/scoring.css"
      /><link rel="stylesheet" href="${PREFIX}static/footage.css" />
      <script src="${PREFIX}static/tournament.js" defer></script>`,
    event: await eventOf(request, deps),
    session: { userName: c.session.userName, rights: c.session.rights },
    current: "tournament",
    description: o.description,
    ...(o.crumb === undefined ? {} : { crumb: o.crumb }),
    ...(o.actions === undefined ? {} : { actions: o.actions }),
    ...(o.wide === true ? { width: "wide" as const } : {}),
    ...(o.tab === undefined ? {} : { tabs: tabs(c, o.tab) }),
    body: html`${notices(request)}${o.body}`,
  });
  return send(request, reply, doc, { status: o.status ?? 200, page: "admin", nonce });
}

/** The player's page in the hub's look (the event's theme), for a phone and a desktop. */
export async function hubPage(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: AppDeps,
  o: { title: string; body: Slot; signedIn: boolean; status?: number },
): Promise<FastifyReply> {
  const nonce = newNonce();
  const event = await eventOf(request, deps);
  const doc = html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${o.title}</title>
        <link rel="stylesheet" href="${PREFIX}static/ui.css" />
        <link rel="stylesheet" href="/theming/current/tokens.css" />
        <link rel="stylesheet" href="${PREFIX}static/tournament.css" />
        <link rel="stylesheet" href="${PREFIX}static/card.css" />
        <link rel="stylesheet" href="${PREFIX}static/hub.css" />
        <link rel="stylesheet" href="${PREFIX}static/footage.css" />
        <script src="${PREFIX}static/tournament.js" defer></script>
      </head>
      <body class="lanstage-page lanstage-surface lanstage-surface--hub trn-hub">
        <header class="trn-frame">
          <a class="trn-frame__event" href="/"
            ><img class="trn-frame__logo" src="/theming/logo" alt="" /><span
              >${event?.name ?? "Event"}</span
            ></a
          >
          <nav class="trn-frame__nav" aria-label="The hub">
            <a href="/">${icon("pulse")}<span>Now</span></a>
            <a href="${PREFIX}" aria-current="page">${icon("flag")}<span>Play</span></a>
            ${
              o.signedIn
                ? html`<form method="post" action="/admin/sign-out">
                    <button type="submit">${icon("out")}<span>Sign out</span></button>
                  </form>`
                : html`<a href="${SIGN_IN}?next=${encodeURIComponent(PREFIX)}"
                    >${icon("users")}<span>Sign in</span></a
                  >`
            }
          </nav>
        </header>
        <main class="trn-hub__main">
          <h1 class="trn-hub__title">${o.title}</h1>
          ${notices(request)}${o.body}
        </main>
      </body>
    </html>`;
  return send(request, reply, doc, { status: o.status ?? 200, page: "surface", nonce });
}

/** `?done=` and `?error=` from a form's redirect, as a notice at the top. */
function notices(request: FastifyRequest): Slot {
  const q = request.query as { done?: string; error?: string };
  if (typeof q.error === "string" && q.error !== "")
    return html`<div class="lanstage-notice lanstage-notice--down" role="alert">
      ${icon("alert")}
      <div class="lanstage-notice__body">
        <p class="lanstage-notice__title">That did not work</p>
        <p>${q.error}</p>
      </div>
    </div>`;
  if (typeof q.done === "string" && q.done !== "")
    return html`<div class="lanstage-notice lanstage-notice--ok" role="status">
      ${icon("check-circle")}
      <div class="lanstage-notice__body"><p class="lanstage-notice__title">${q.done}</p></div>
    </div>`;
  return "";
}

/** Pages answer pages: sign in when signed out, and a refusal in words. */
export function pageErrors(scope: FastifyInstance, deps: AppDeps): void {
  scope.setErrorHandler(async (err: FastifyError, request, reply) => {
    const back = `${PREFIX}${request.url.replace(/^\//, "")}`;
    if (err instanceof NotSignedIn)
      return reply.redirect(`${SIGN_IN}?next=${encodeURIComponent(back)}`, 303);
    const known = err instanceof KitError;
    if (known) deps.log.info({ code: err.code, msg: err.message }, "a tournament page was refused");
    else deps.log.error({ err }, "a tournament page failed");
    const pageErr = known
      ? { status: err.status, code: err.code, message: err.message }
      : { status: 500, code: "internal", message: "" };
    const session = await maybeSignedIn(deps, request).catch(() => null);
    const viewer =
      session === null ? undefined : { userName: session.userName, rights: session.rights };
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
        page: "Tournament",
        ...(request.method === "GET" ? { retry: back } : {}),
        back: { href: `${PREFIX}crew`, label: "Back to the tournament" },
      }),
    });
    return send(request, reply, doc, { status: pageErr.status, page: "admin", nonce });
  });
}

const CSS = ["ui", "tournament", "card", "hub", "desk", "teams", "setup", "settings", "format", "scoring", "footage"]; // prettier-ignore
const TYPES: Record<string, string> = {
  ...Object.fromEntries(CSS.map((name) => [`${name}.css`, "text/css; charset=utf-8"])),
  "tournament.js": "text/javascript; charset=utf-8",
};
const files = new Map<string, Promise<Buffer>>();

export function staticRoutes(app: FastifyInstance): void {
  app.get<{ Params: { name: string } }>("/static/:name", async (request, reply) => {
    const name = request.params.name;
    const type = TYPES[name];
    if (type === undefined) throw new KitError(undefined, { status: 404, code: "not_found" });
    let bytes = files.get(name);
    if (bytes === undefined) {
      // ui.css is packages/ui's own, so these pages look like every other platform page.
      const path =
        name === "ui.css"
          ? createRequire(import.meta.url).resolve("@lanstage/ui/ui.css")
          : new URL(name, STATIC);
      bytes = readFile(path).catch((err: unknown) => {
        files.delete(name);
        throw err;
      });
      files.set(name, bytes);
    }
    return reply
      .type(type)
      .header("cache-control", "no-cache")
      .send(await bytes);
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
  payload?: Record<string, unknown>,
): Promise<ApiAnswer> {
  const key = formText(request, "idempotency_key");
  const res = await app.inject({
    method,
    url,
    headers: {
      host: request.headers.host ?? "",
      cookie: request.headers.cookie ?? "",
      ...(payload === undefined ? {} : { "content-type": "application/json" }),
      ...(request.headers["x-forwarded-for"] === undefined
        ? {}
        : { "x-forwarded-for": request.headers["x-forwarded-for"] }),
      ...(key === null || method === "GET" ? {} : { "idempotency-key": key }),
    },
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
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

/** Back to a page after a form, with the API's refusal or a word of success as its notice. */
export function back(
  reply: FastifyReply,
  path: string,
  a?: ApiAnswer,
  done?: string,
): FastifyReply {
  const sep = path.includes("?") ? "&" : "?";
  const refused = a !== undefined && a.status >= 400;
  const message = (
    (a?.body.error as { message?: string } | undefined)?.message ?? "That did not work."
  ).replace(/`/g, "");
  const tail = refused
    ? `${sep}error=${encodeURIComponent(message)}`
    : done === undefined
      ? ""
      : `${sep}done=${encodeURIComponent(done)}`;
  return reply.redirect(`${PREFIX}${path}${tail}`, 303);
}

/** A score screen sent but not yet registered with matches (routes-screens.ts): "sending…". */
export const sending = (a: ApiAnswer): boolean =>
  (a.body.screen as { state?: string } | undefined)?.state === "registering";

/** A form's text field, or null. */
export function formText(request: FastifyRequest, name: string): string | null {
  const v = ((request.body ?? {}) as Record<string, unknown>)[name];
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}
