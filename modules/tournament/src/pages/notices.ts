/** `?done=` and `?error=` from a form's redirect, as a notice at the top of a page. */
import type { FastifyRequest } from "fastify";
import { html, icon } from "@lanstage/ui";
import type { Slot } from "@lanstage/ui";
import { english } from "./messages.js";
import type { Translate } from "./messages.js";

/** The words are the visitor's on the hub's pages and English on the crew's. */
export function notices(request: FastifyRequest, t: Translate = english): Slot {
  const q = request.query as { done?: string; error?: string };
  if (typeof q.error === "string" && q.error !== "")
    return html`<div class="lanstage-notice lanstage-notice--down" role="alert">
      ${icon("alert")}
      <div class="lanstage-notice__body">
        <p class="lanstage-notice__title">${t("notice.failed")}</p>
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
