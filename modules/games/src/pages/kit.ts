/**
 * What the Games pages share (#1267): the hub's frame and look (the event's theme through
 * theming's tokens.css for the `hub` surface, as the Food and Play pages), the static files, and
 * the pages' answers when something is refused or down. Until the App track's tab bar exists the
 * pages are linked from the hub's front page (Q4); the bar here holds only pages that exist.
 */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { FastifyReply, FastifyRequest } from "fastify";
import { KitError, eventPageCsp, newNonce } from "@lanstage/kit";
import type { TenantContext } from "@lanstage/kit";
import { html, icon } from "@lanstage/ui";
import type { Html, Slot } from "@lanstage/ui";
import type { AppDeps } from "../http.js";

export const SIGN_IN = "/admin/sign-in";
/** Caddy strips this prefix, so the module's own page paths start at `/`. */
export const PREFIX = "/games/";
const STATIC = new URL("../../static/", import.meta.url);

/** Where a guest signs in to come back to `path` (a path under the Games pages). */
export const signInTo = (path = PREFIX): string => `${SIGN_IN}?next=${encodeURIComponent(path)}`;

/** The hub's bar: Now and Games, the other pages behind More (Food and Play when they are on). */
function frame(event: string, ctx: TenantContext | null, signedIn: boolean, back: string): Html {
  const on = (m: string) => ctx?.flags[`${m}.enabled`] !== false;
  return html`<header class="games-frame">
    <a class="games-frame__event" href="/"
      ><img class="games-frame__logo" src="/theming/logo" alt="" /><span class="games-frame__name"
        >${event}</span
      ></a
    >
    <nav class="games-hubbar" aria-label="The hub">
      <a class="games-hubbar__item" href="/">${icon("pulse")}<span>Now</span></a>
      <a class="games-hubbar__item" href="${PREFIX}" aria-current="page"
        >${icon("monitor")}<span>Games</span></a
      >
      <button class="games-hubbar__item" type="button" popovertarget="games-more">
        ${icon("more")}<span>More</span>
      </button>
      <div class="games-more" id="games-more" popover>
        ${on("pizza") ? html`<a href="/pizza/">Food</a>` : ""}
        ${on("tournament") ? html`<a href="/notify/play">Play</a>` : ""}
        <a href="/notify/privacy">Privacy</a>
        ${
          signedIn
            ? html`<form method="post" action="/admin/sign-out">
                <button type="submit">Sign out</button>
              </form>`
            : html`<a href="${signInTo(back)}">Sign in</a>`
        }
      </div>
    </nav>
  </header>`;
}

export interface PageOptions {
  title: string;
  /** False when the body carries the page's own h1 (a game's cover, a state). */
  heading?: boolean;
  /** What the page is about, under its title. */
  lead?: Slot;
  back?: { href: string; label: string };
  body: Slot;
  signedIn: boolean;
  status?: number;
}

/** A Games page in the hub's frame. */
export async function hubPage(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: AppDeps,
  o: PageOptions,
): Promise<FastifyReply> {
  const nonce = newNonce();
  const event = await deps.tenants
    .event(request.headers.host, request.headers.cookie)
    .catch(() => null);
  const back = o.back
    ? html`<a class="games-back" href="${o.back.href}">‹ ${o.back.label}</a>`
    : "";
  const doc = html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${o.title}${event?.name ? ` · ${event.name}` : ""}</title>
        <link rel="stylesheet" href="${PREFIX}static/ui.css" />
        <link rel="stylesheet" href="/theming/current/tokens.css" />
        <link rel="stylesheet" href="${PREFIX}static/hub.css" />
        <link rel="stylesheet" href="${PREFIX}static/games.css" />
        <link rel="stylesheet" href="${PREFIX}static/game.css" />
      </head>
      <body class="lanstage-page lanstage-surface lanstage-surface--hub games-hub">
        ${frame(event?.name ?? "Event", request.tenant, o.signedIn, `${PREFIX}${request.url.replace(/^\//, "")}`)}
        <main class="games-hub__main">
          ${back} ${o.heading === false ? "" : html`<h1 class="games-hub__title">${o.title}</h1>`}
          ${o.lead ? html`<p class="games-hub__lead">${o.lead}</p>` : ""} ${o.body}
        </main>
      </body>
    </html>`;
  return reply
    .type("text/html; charset=utf-8")
    .header("content-security-policy", eventPageCsp(nonce, request.hostname, { page: "surface" }))
    .header("cache-control", "no-store")
    .header("x-content-type-options", "nosniff")
    .status(o.status ?? 200)
    .send(doc.toString());
}

/**
 * A state in place of a page's content (sheet 10): a mark in a circle, a title, a sentence and
 * maybe an action. `h1` when the state is the page (no title above it).
 */
export const state = (o: {
  mark: Slot;
  kind: "quiet" | "unknown" | "down";
  title: string;
  text: Slot;
  action?: Slot;
  h1?: boolean;
}): Html =>
  html`<div class="games-state">
    <span class="games-state__mark games-state__mark--${o.kind}" aria-hidden="true">${o.mark}</span>
    ${o.h1 === true ? html`<h1>${o.title}</h1>` : html`<h2>${o.title}</h2>`}
    <p>${o.text}</p>
    ${o.action ?? ""}
  </div>`;

/** Games is down (E2, sheet 10): the page says so plainly, with the red "!"; nothing else breaks. */
export const downState = (): Html =>
  state({
    mark: "!",
    kind: "down",
    title: "Games can't be shown",
    text: "Try again in a minute. Your follows are safe and alerts still arrive.",
    action: html`<a class="lanstage-button lanstage-button--primary" href="${PREFIX}"
      >Try again</a
    >`,
    h1: true,
  });

/** The pages' refusals: off at this event, a guest kept out, or down. */
export async function pageError(
  err: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
  deps: AppDeps,
): Promise<FastifyReply> {
  const signedIn = request.headers.cookie?.includes("lanstage_session=") === true;
  // Only where signing in lets the person in: a guest (401), or a guest the info-page mode keeps
  // out. Any other 403 (a cross-site post's `origin_refused`) would loop through sign-in.
  if (err instanceof KitError && (err.status === 401 || err.code === "info_pages_closed"))
    return reply.redirect(signInTo(`${PREFIX}${request.url.replace(/^\//, "")}`), 303);
  if (err instanceof KitError && err.status === 403) {
    deps.log.info({ code: err.code, msg: err.message }, "a Games page was refused");
    return hubPage(request, reply, deps, {
      title: "Games",
      heading: false,
      signedIn,
      status: 403,
      body: state({
        mark: "!",
        kind: "down",
        title: "Couldn't do that",
        text: "Nothing changed. Open Games and try again from there.",
        action: html`<a class="lanstage-button lanstage-button--primary" href="${PREFIX}"
          >All games</a
        >`,
        h1: true,
      }),
    });
  }
  if (err instanceof KitError && err.status === 404)
    return hubPage(request, reply, deps, {
      title: "Games",
      heading: false,
      signedIn,
      status: 404,
      body: state({
        mark: "?",
        kind: "unknown",
        title: "Games are not at this event",
        text: "The organisers have not switched Games on.",
        h1: true,
      }),
    });
  deps.log.error({ err }, "a Games page failed");
  return hubPage(request, reply, deps, {
    title: "Games",
    heading: false,
    signedIn,
    status: 503,
    body: downState(),
  });
}

const TYPES: Record<string, string> = {
  "ui.css": "text/css; charset=utf-8",
  "hub.css": "text/css; charset=utf-8",
  "games.css": "text/css; charset=utf-8",
  "game.css": "text/css; charset=utf-8",
  // The organiser's Games page (#1266, crew-kit.ts).
  "games-crew.css": "text/css; charset=utf-8",
  "games-hot.css": "text/css; charset=utf-8",
  "games.js": "text/javascript; charset=utf-8",
};
const files = new Map<string, Promise<Buffer>>();

/** ui.css is packages/ui's own, so these pages look like every other platform page. */
export async function staticFile(name: string, reply: FastifyReply): Promise<FastifyReply> {
  const type = TYPES[name];
  // Plain, not the pages' 404, which says Games is off at the event.
  if (type === undefined)
    return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
  let bytes = files.get(name);
  if (bytes === undefined) {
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
}
