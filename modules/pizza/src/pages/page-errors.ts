/**
 * Pages answer pages: sign in when signed out, and a refusal in words. A visitor's page (all but
 * the crew's and the integrations') answers in the hub's look and the visitor's language, with the
 * way back to Food (#1604); the API's refusals are English, so a page in another language says
 * what happened in its own words. The organisers' pages keep the organiser shell's error page.
 */
import type { FastifyError, FastifyInstance, FastifyRequest } from "fastify";
import { KitError, NotSignedIn, newNonce } from "@lanstage/kit";
import { errorTitle, errorView, html, shellPage } from "@lanstage/ui";
import { whoIs } from "../http.js";
import type { AppDeps } from "../http.js";
import { hubPage } from "./hub-page.js";
import { PREFIX, SIGN_IN, eventOf, send } from "./kit.js";
import { pageLanguageOf, translator } from "./messages.js";

const isOrganisers = (request: FastifyRequest): boolean =>
  /^\/(crew|integrations)(\/|\?|$)/.test(request.url);

export function pageErrors(scope: FastifyInstance, deps: AppDeps): void {
  scope.setErrorHandler(async (err: FastifyError, request, reply) => {
    const back = `${PREFIX}${request.url.replace(/^\//, "")}`;
    if (err instanceof NotSignedIn)
      return reply.redirect(`${SIGN_IN}?next=${encodeURIComponent(back)}`, 303);
    const known = err instanceof KitError;
    if (known) deps.log.info({ code: err.code, msg: err.message }, "a Food page was refused");
    else deps.log.error({ err }, "a Food page failed");
    const pageErr = known
      ? { status: err.status, code: err.code, message: err.message }
      : { status: 500, code: "internal", message: "" };
    if (!isOrganisers(request)) {
      const tenant = request.tenant?.tenant_id;
      const lang = await pageLanguageOf(
        () => (tenant === undefined ? Promise.resolve("en") : deps.language(tenant)),
        request.headers.cookie,
      );
      const t = translator(lang);
      const missing = pageErr.status === 404;
      const text =
        lang === "en" && known && pageErr.message !== ""
          ? pageErr.message
          : t(missing ? "error.not_found_text" : "error.failed_text");
      return hubPage(
        request,
        reply,
        deps,
        { lang, t },
        {
          title: t(missing ? "error.not_found" : "error.failed"),
          status: pageErr.status,
          body: html`<p>${text}</p>
            <p>
              <a class="lanstage-button lanstage-button--primary" href="${PREFIX}"
                >${t("error.back")}</a
              >
            </p>`,
        },
      );
    }
    const { session } = await whoIs(deps, request).catch(() => ({ session: null }));
    const nonce = newNonce();
    const doc = shellPage({
      title: errorTitle(pageErr),
      nonce,
      cssHref: `${PREFIX}static/ui.css`,
      event: await eventOf(request, deps),
      ...(session === null
        ? {}
        : { session: { userName: session.userName, rights: session.rights, look: session.look } }),
      plain: true,
      description: "",
      body: errorView(pageErr, {
        ...(session === null
          ? {}
          : { session: { userName: session.userName, rights: session.rights } }),
        page: "Food",
        ...(request.method === "GET" ? { retry: back } : {}),
        back: { href: `${PREFIX}crew`, label: "Back to Food" },
      }),
    });
    return send(request, reply, doc, { status: pageErr.status, page: "admin", nonce });
  });
}
