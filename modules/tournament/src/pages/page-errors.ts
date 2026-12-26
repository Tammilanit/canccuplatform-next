/**
 * Pages answer pages: sign in when signed out, and a refusal in words. A visitor's page (all but
 * the crew's) answers in the hub's look and the visitor's language, with the way back to My
 * sessions (#1604); the crew's pages keep the organiser shell's English error page.
 */
import type { FastifyError, FastifyInstance, FastifyRequest } from "fastify";
import { KitError, NotSignedIn, newNonce } from "@lanstage/kit";
import { errorTitle, errorView, html, shellPage } from "@lanstage/ui";
import { SIGN_IN, maybeSignedIn } from "../http.js";
import type { AppDeps } from "../http.js";
import { hubPage } from "./hub-page.js";
import { PREFIX, eventOf, send } from "./kit.js";
import { refusalIn, wordsFor } from "./messages.js";

interface PageErr {
  status: number;
  code: string;
  message: string;
}

const isCrew = (request: FastifyRequest): boolean => /^\/crew(\/|\?|$)/.test(request.url);

export function pageErrors(scope: FastifyInstance, deps: AppDeps): void {
  scope.setErrorHandler(async (err: FastifyError, request, reply) => {
    const back = `${PREFIX}${request.url.replace(/^\//, "")}`;
    if (err instanceof NotSignedIn)
      return reply.redirect(`${SIGN_IN}?next=${encodeURIComponent(back)}`, 303);
    const known = err instanceof KitError;
    if (known) deps.log.info({ code: err.code, msg: err.message }, "a tournament page was refused");
    else deps.log.error({ err }, "a tournament page failed");
    const pageErr: PageErr = known
      ? { status: err.status, code: err.code, message: err.message }
      : { status: 500, code: "internal", message: "" };
    const session = await maybeSignedIn(deps, request).catch(() => null);
    if (!isCrew(request)) {
      const t = await wordsFor(deps, request);
      // By its code in the visitor's words, else the text the page threw (already theirs).
      const said = refusalIn(t, { status: pageErr.status, body: { error: pageErr } }).body
        .error as {
        message: string;
      };
      return hubPage(request, reply, deps, {
        title: t(pageErr.status === 404 ? "error.not_found" : "notice.failed"),
        session,
        t,
        status: pageErr.status,
        body: html`<p class="trn-hint">
            ${known && said.message !== "" ? said.message : t("error.failed_text")}
          </p>
          <p>
            <a class="lanstage-button lanstage-button--primary" href="${PREFIX}"
              >${t("error.back")}</a
            >
          </p>`,
      });
    }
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
        page: "Tournament",
        ...(request.method === "GET" ? { retry: back } : {}),
        back: { href: `${PREFIX}crew`, label: "Back to the tournament" },
      }),
    });
    return send(request, reply, doc, { status: pageErr.status, page: "admin", nonce });
  });
}
