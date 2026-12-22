/**
 * The event's alert webhook as a row of Integrations (#1303; contracts/admin.md, Alert delivery):
 * admin keeps it and sets it on Health → Alert settings, so this row only says whether it is set,
 * by its last four characters, and links there. It is read from admin's API as the person, as the
 * Food settings page does; when admin does not answer, the row says so and still links there. The
 * page is for `admin.integrations.write`, admin's read for `admin.health.read`: a person without
 * the second is told so, with no link to a page that would refuse them too.
 */
import type { FastifyRequest } from "fastify";
import { html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { AppDeps } from "../http.js";
import type { PageCtx } from "./kit.js";

const PATH = "/api/admin/alerts/webhook";
const OPEN = "/admin/health-view/alerts#webhook";

export interface AlertWebhook {
  set: boolean;
  last4: string | null;
}

/** The webhook's state, "forbidden" when admin refused the person, or null when it did not answer. */
export async function alertWebhook(
  deps: AppDeps,
  request: FastifyRequest,
): Promise<AlertWebhook | "forbidden" | null> {
  const forwarded = request.headers["x-forwarded-for"];
  try {
    const r = await deps.admin.request("GET", PATH, {
      headers: {
        cookie: request.headers.cookie ?? "",
        host: request.headers.host ?? "",
        ...(typeof forwarded === "string" ? { "x-forwarded-for": forwarded } : {}),
      },
    });
    if (r.status === 403) return "forbidden";
    if (r.status !== 200) return null;
    const body = r.body as Partial<AlertWebhook> | undefined;
    return { set: body?.set === true, last4: body?.last4 ?? null };
  } catch {
    return null;
  }
}

export function alertWebhookView(c: PageCtx, w: AlertWebhook | "forbidden" | null): Html {
  const state =
    w === "forbidden"
      ? c.t("integrations.alerts_forbidden")
      : w === null
        ? c.t("integrations.alerts_unknown")
        : w.set
          ? c.t("integrations.alerts_set", { last_four: w.last4 ?? "" })
          : c.t("integrations.alerts_not_set");
  return html`<section class="pizza-part pizza-stack">
    <h2 class="pizza-part__title">${c.t("integrations.alerts")}</h2>
    <p>${c.t("integrations.alerts_text")}</p>
    <p class="pizza-title">${state}</p>
    ${
      w === "forbidden"
        ? ""
        : html`<p>
            <a class="lanstage-button lanstage-button--secondary" href="${OPEN}"
              >${c.t("integrations.alerts_open")}</a
            >
          </p>`
    }
  </section>`;
}
