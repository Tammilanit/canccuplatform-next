/**
 * The player's page in the hub's look (the event's theme), for a phone and a desktop, under the
 * hub's one menu (#1555) with Play marked: these are the pages Play leads to. It speaks the
 * visitor's language (#1604): `<html lang>`, the menu's words and the notices.
 */
import type { FastifyReply, FastifyRequest } from "fastify";
import { newNonce } from "@lanstage/kit";
import type { Session } from "@lanstage/kit";
import { HUB_MANIFEST, html, hubBar } from "@lanstage/ui";
import type { Slot } from "@lanstage/ui";
import { SIGN_IN } from "../http.js";
import type { AppDeps } from "../http.js";
import { PREFIX, eventOf, send } from "./kit.js";
import type { Translate } from "./messages.js";
import { notices } from "./notices.js";

export async function hubPage(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: AppDeps,
  o: { title: string; body: Slot; session: Session | null; t: Translate; status?: number },
): Promise<FastifyReply> {
  const nonce = newNonce();
  const event = await eventOf(request, deps);
  const doc = html`<!doctype html>
    <html lang="${o.t.lang}">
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
        <link rel="manifest" href="${HUB_MANIFEST}" />
        <script src="${PREFIX}static/tournament.js" defer></script>
      </head>
      <body class="lanstage-page lanstage-surface lanstage-surface--hub trn-hub">
        ${hubBar({
          event,
          current: "play",
          flags: request.tenant?.flags,
          session: o.session,
          signIn: `${SIGN_IN}?next=${encodeURIComponent(`${PREFIX}${request.url.replace(/^\//, "")}`)}`,
          lang: o.t.lang,
        })}
        <main class="trn-hub__main">
          <h1 class="trn-hub__title">${o.title}</h1>
          ${notices(request, o.t)}${o.body}
        </main>
      </body>
    </html>`;
  return send(request, reply, doc, { status: o.status ?? 200, page: "surface", nonce });
}
