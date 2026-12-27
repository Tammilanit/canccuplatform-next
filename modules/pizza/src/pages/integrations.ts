/**
 * Admin → Integrations (`/pizza/integrations`, mockup 20; `admin.integrations.write`): the AI
 * reader's provider key, set, replaced and revoked. The key goes in once and is never shown again:
 * the page has only its last four characters, who set it and when, its last use and the month's
 * reads. Served by pizza, the reader's only user, in the organiser shell's Admin group. Below the
 * key, the month's read log (#789 item 12): each read, its outcome and cost, and the month's total
 * against the account's limit, warned of from 80 %, so nobody waits for the provider's Console.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { KitError } from "@lanstage/kit";
import { askAttrs, attrs, html, notice } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { AppDeps } from "../http.js";
import { INTEGRATIONS_WRITE } from "../policy.js";
import { MAX_PAGES, PROVIDER, timeoutFor } from "../reader.js";
import { PREFIX, back, formKey, formText, must, organiserPage, pageCtx, viaApi } from "./kit.js";
import type { PageCtx } from "./kit.js";
import { flash } from "./order-view.js";
import { alertWebhook, alertWebhookView } from "./alert-webhook.js";
import type { AlertWebhook } from "./alert-webhook.js";
import type { MessageKey } from "./messages.js";

interface KeyStatus {
  provider: string;
  model: string;
  set: boolean;
  last4: string | null;
  set_by: { name: string | null } | null;
  set_at: string | null;
  last_used_at: string | null;
  rejected: boolean;
  reads_this_month: number;
}

const date = (c: PageCtx, iso: string | null) =>
  iso === null
    ? ""
    : new Intl.DateTimeFormat(c.lang === "fi" ? "fi-FI" : "en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: c.zone,
      }).format(new Date(iso));

interface ReadLog {
  reads: {
    at: string;
    kind: string;
    pages: number;
    outcome: string;
    reason: string | null;
    input_tokens: number | null;
    output_tokens: number | null;
    cost_micro_usd: number;
    ms: number | null;
  }[];
  totals: { reads: number; cost_micro_usd: number; limit_micro_usd: number | null };
}

/**
 * A read is reserved as failed and noted when the provider answers (`takeReader`), so a reservation
 * with no time yet, younger than the longest read and a minute, is one still running. An older one
 * was never noted (the process died mid-call) and stays failed.
 */
const RUNNING_MS = timeoutFor(MAX_PAGES) + 60_000;
const outcomeOf = (r: ReadLog["reads"][number], now: Date): string =>
  r.outcome === "failed" && r.ms === null && now.getTime() - Date.parse(r.at) < RUNNING_MS
    ? "running"
    : r.outcome;

/** The share of the limit from which the page warns (D23). */
const WARN_AT = 0.8;

/** Dollars from micro-dollars: a cent's fraction shows to the tenth of a cent's tenth. */
function usd(c: PageCtx, micro: number): string {
  const small = micro > 0 && micro < 10_000;
  return new Intl.NumberFormat(c.lang === "fi" ? "fi-FI" : "en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: small ? 4 : 2,
    maximumFractionDigits: small ? 4 : 2,
  }).format(micro / 1_000_000);
}

function logView(c: PageCtx, log: ReadLog, now: Date): Html {
  const t = log.totals;
  const total =
    t.reads === 1
      ? c.t("reads.total_one", { cost: usd(c, t.cost_micro_usd) })
      : c.t("reads.total", { n: t.reads, cost: usd(c, t.cost_micro_usd) });
  const near = t.limit_micro_usd !== null && t.cost_micro_usd >= WARN_AT * t.limit_micro_usd;
  const count = new Intl.NumberFormat(c.lang === "fi" ? "fi-FI" : "en-US");
  return html`<section class="pizza-part pizza-stack pizza-reads">
    <h2 class="pizza-part__title">${c.t("reads.title")}</h2>
    <p class="pizza-title">${total}</p>
    ${
      t.limit_micro_usd === null
        ? ""
        : html`<p class="${near ? "pizza-warn" : "pizza-muted"}">
            ${c.t("reads.of_limit", {
              cost: usd(c, t.cost_micro_usd),
              limit: usd(c, t.limit_micro_usd),
            })}
          </p>`
    }
    ${near ? notice({ kind: "warn", title: c.t("reads.near_limit") }) : ""}
    ${
      log.reads.length === 0
        ? html`<p class="lanstage-muted">${c.t("reads.none")}</p>`
        : html`<ul class="pizza-people pizza-list">
            ${log.reads.map(
              (r) =>
                html`<li class="pizza-person">
                  <span class="pizza-person__text"
                    ><span class="pizza-person__name"
                      >${
                        r.kind === "receipt"
                          ? c.t("reads.receipt")
                          : r.pages === 1
                            ? c.t("reads.menu_one")
                            : c.t("reads.menu", { n: r.pages })
                      }
                      · ${c.t(`reads.${outcomeOf(r, now)}` as MessageKey)}</span
                    ><span class="pizza-person__what"
                      >${date(c, r.at)}${
                        r.input_tokens === null
                          ? ""
                          : ` · ${c.t("reads.tokens_n", {
                              n: count.format(r.input_tokens + (r.output_tokens ?? 0)),
                            })}`
                      }${r.reason === null ? "" : ` · ${r.reason}`}</span
                    ></span
                  ><span class="pizza-amount lanstage-num">${usd(c, r.cost_micro_usd)}</span>
                </li>`,
            )}
          </ul>`
    }
  </section>`;
}

/** The Console's page where an API key is made (#782 item 6). */
const CONSOLE_KEYS = "https://console.anthropic.com/settings/keys";

/** How to get the reader's key, step by step (#782 item 6, D5): open until a key is set. */
function howTo(c: PageCtx, set: boolean): Html {
  const steps = (
    ["howto.step1", "howto.step2", "howto.step3", "howto.step4", "howto.step5"] as const
  ).map((k) => html`<li class="pizza-howto__step">${c.t(k)}</li>`);
  return html`<details${attrs({ class: "pizza-howto", open: !set })}>
    <summary>${c.t("howto.title")}</summary>
    <ol>${steps}</ol>
    <p>${c.t("howto.cost")}</p>
    <p class="lanstage-muted lanstage-small">${c.t("howto.subscription")}</p>
    <p><a href="${CONSOLE_KEYS}" target="_blank" rel="noopener noreferrer">${c.t("howto.link")}</a></p>
  </details>`;
}

function view(
  c: PageCtx,
  k: KeyStatus,
  log: ReadLog,
  hook: AlertWebhook | "forbidden" | null,
  now: Date,
  error?: string,
): Html {
  return html`${flash(error)}
    <section class="pizza-part pizza-stack pizza-key">
      <h2 class="pizza-part__title">${c.t("integrations.reader")}</h2>
      <p class="lanstage-muted">${PROVIDER.name} · ${PROVIDER.model}</p>
      <p>${c.t("integrations.reader_text")}</p>
      ${
        k.rejected
          ? notice({
              kind: "down",
              title: c.t("integrations.rejected", { provider: PROVIDER.name }),
            })
          : ""
      }
      ${
        k.set
          ? html`<p class="pizza-title">
                ${c.t("integrations.key_ending", { last_four: k.last4 ?? "" })}
              </p>
              <p class="lanstage-muted">
                ${c.t("integrations.set_by", { name: k.set_by?.name ?? "—", date: date(c, k.set_at) })}
              </p>
              <p class="lanstage-muted">
                ${
                  k.last_used_at === null
                    ? c.t("integrations.never_used")
                    : c.t("integrations.last_used", { date: date(c, k.last_used_at) })
                }
                ·
                ${
                  k.reads_this_month === 1
                    ? c.t("integrations.read_one")
                    : c.t("integrations.reads", { n: k.reads_this_month })
                }
              </p>`
          : html`<p class="pizza-title">${c.t("integrations.not_set")}</p>`
      }
      ${howTo(c, k.set)}
      <form method="post" action="${PREFIX}integrations/key" class="pizza-form">
        ${formKey()}
        <label class="lanstage-field"
          ><span class="lanstage-field__label">${c.t("integrations.key")}</span
          ><input
            class="lanstage-input"
            type="password"
            name="api_key"
            autocomplete="off"
            spellcheck="false"
            required
        /></label>
        <p class="lanstage-muted lanstage-small">${c.t("integrations.kept")}</p>
        <button class="lanstage-button lanstage-button--primary" type="submit">
          ${c.t(k.set ? "integrations.replace" : "integrations.set")}
        </button>
      </form>
      ${
        k.set
          ? html`<form method="post" action="${PREFIX}integrations/revoke" class="pizza-form">
              ${formKey()}
              <p class="lanstage-muted lanstage-small">${c.t("integrations.revoke_text")}</p>
              <button${attrs({
                class: "lanstage-button lanstage-button--danger",
                type: "submit",
                // A revoked key is gone: only the provider gives one again (#1671).
                ...askAttrs({
                  title: c.t("integrations.revoke_ask"),
                  follows: c.t("integrations.revoke_text"),
                  loss: c.t("integrations.revoke_loss"),
                  act: c.t("integrations.revoke"),
                  keep: c.t("integrations.revoke_keep"),
                }),
              })}>
                ${c.t("integrations.revoke")}
              </button>
            </form>`
          : ""
      }
      <p class="lanstage-muted lanstage-small">
        <a href="${PREFIX}crew/settings">${c.t("integrations.off")}</a>
      </p>
    </section>
    ${logView(c, log, now)} ${alertWebhookView(c, hook)}`;
}

export function integrationsPages(app: FastifyInstance, deps: AppDeps): void {
  const admin = async (request: FastifyRequest) => {
    const c = await pageCtx(deps, request);
    if (!c.session.rights.has(INTEGRATIONS_WRITE))
      throw new KitError(`needs right ${INTEGRATIONS_WRITE}`, {
        status: 403,
        code: "missing_right",
      });
    return c;
  };

  app.get<{ Querystring: { error?: string } }>("/integrations", async (request, reply) => {
    const c = await admin(request);
    const k = must(
      await viaApi(app, request, "GET", "/api/pizza/reader/key"),
    ) as unknown as KeyStatus;
    const log = must(
      await viaApi(app, request, "GET", "/api/pizza/reader/reads"),
    ) as unknown as ReadLog;
    return organiserPage(request, reply, deps, c, {
      title: c.t("integrations.title"),
      description: c.t("about.integrations"),
      current: "integrations",
      narrow: true,
      body: view(c, k, log, await alertWebhook(deps, request), deps.now(), request.query.error),
    });
  });

  app.post("/integrations/key", async (request, reply) => {
    await admin(request);
    const a = await viaApi(app, request, "PUT", "/api/pizza/reader/key", {
      api_key: formText(request, "api_key") ?? "",
    });
    return back(reply, "integrations", a);
  });

  app.post("/integrations/revoke", async (request, reply) => {
    await admin(request);
    const a = await viaApi(app, request, "DELETE", "/api/pizza/reader/key");
    return back(reply, "integrations", a);
  });
}
