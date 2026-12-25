/**
 * The attendee's and the holder's Food pages in the hub's look (the event's theme), under the hub's
 * one menu (packages/ui's hubBar, #1555) with Food marked.
 */
import type { FastifyReply, FastifyRequest } from "fastify";
import { newNonce } from "@lanstage/kit";
import { HUB_MANIFEST, attrs, html, hubBar } from "@lanstage/ui";
import type { Slot } from "@lanstage/ui";
import { headerOf } from "../http.js";
import type { AppDeps } from "../http.js";
import { PREFIX, SIGN_IN, eventOf, send } from "./kit.js";
import type { PageCtx } from "./kit.js";
import type { Translate } from "./messages.js";

/**
 * The holder's page: the hub's look, which takes the event's theme (theming's tokens.css for the
 * `hub` surface), in the hub's frame, laid out for a phone and for a desktop, with the way back at its top.
 */
export async function hubPage(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: AppDeps,
  c: Pick<PageCtx, "lang"> & { t: Translate },
  o: {
    title: string;
    back?: { href: string; label: string };
    body: Slot;
    status?: number;
    /** The live stream the page follows (static/food.js): a change redraws it, no polling (D13). */
    live?: { url: string; offline: string };
    /** The page's width on a desktop: one readable column, or two used together (static/wide.css). */
    layout?: "column" | "pair";
  },
): Promise<FastifyReply> {
  const nonce = newNonce();
  const [event, session] = await Promise.all([
    eventOf(request, deps),
    // A page outlives admin: with admin down the menu reads the visitor as a guest.
    deps.rights.fromHeaders((name) => headerOf(request, name)).catch(() => null),
  ]);
  const back =
    o.back === undefined
      ? ""
      : html`<a class="pizza-back" href="${o.back.href}">‹ ${o.back.label}</a>`;
  const doc = html`<!doctype html>
    <html lang="${c.lang}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${o.title}</title>
        <link rel="stylesheet" href="${PREFIX}static/ui.css" />
        <link rel="stylesheet" href="/theming/current/tokens.css" />
        <link rel="stylesheet" href="${PREFIX}static/pizza.css" />
        <link rel="stylesheet" href="${PREFIX}static/food.css" />
        <link rel="stylesheet" href="${PREFIX}static/money.css" />
        <link rel="stylesheet" href="${PREFIX}static/wide.css" />
        <link rel="stylesheet" href="${PREFIX}static/hub.css" />
        <link rel="stylesheet" href="${PREFIX}static/reads.css" />
        <link rel="manifest" href="${HUB_MANIFEST}" />
      </head>
      <body
        class="lanstage-page lanstage-surface lanstage-surface--hub pizza-hub pizza-hub--${o.layout ?? "column"}"
      >
        ${hubBar({
          event,
          current: "food",
          flags: request.tenant?.flags,
          session,
          signIn: `${SIGN_IN}?next=${encodeURIComponent(PREFIX)}`,
          lang: c.lang,
        })}
        <div class="pizza-hub__head">
          ${back}
          <h1 class="pizza-hub__title">${o.title}</h1>
        </div>
        <main${attrs({ class: "pizza-hub__main", "data-live": o.live?.url, "data-offline": o.live?.offline })}>
          ${o.body}
        </main>
        <script src="${PREFIX}static/pizza.js" defer></script>
        <script src="${PREFIX}static/food.js" defer></script>
        <script src="${PREFIX}static/money.js" defer></script>
        <script src="${PREFIX}static/viewer.js" defer></script>
        <script src="${PREFIX}static/shrink.js" defer></script>
        <script src="${PREFIX}static/progress.js" defer></script>
      </body>
    </html> `;
  return send(request, reply, doc, { status: o.status ?? 200, page: "surface", nonce });
}

/** The Food section's tabs, those the caller may open. */
