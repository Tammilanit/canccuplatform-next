/**
 * The Live data card at the top of Screen studio's Live page (#1498; the drawing the product owner
 * accepted on 2026-12-22, PC and phone). All well, one line that opens to each source; otherwise
 * the problems with their count, what works folded into one line, and what is not used. Before
 * the event it is the setup checklist, with "Preview with sample data". A button shows only to a
 * holder of the right its page needs. Inside a `data-live` part, so it follows the feeds without
 * a reload (static/studio.js keeps its fold open or shut).
 */
import { attrs, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { LiveData, LiveRow, Tone } from "./live-data.js";
import { counted } from "./messages.js";
import { ZONES } from "./page.js";
import { STUDIO } from "./views.js";
import type { ViewContext, ZoneSummary } from "./views.js";

export interface CardOptions {
  /** The event runs or ran: its count is of what is broken; before it, of everything to fix. */
  live: boolean;
  /** The zone editor's sample preview, offered before the event; null: none to offer. */
  sampleHref: string | null;
}

const dot = (tone: Tone): Html =>
  html`<span class="lanstage-dot lanstage-dot--${tone}" aria-hidden="true"></span>`;

function problem(c: ViewContext, r: LiveRow): Html {
  const fix =
    r.fix !== undefined && c.rights.has(r.fix.right)
      ? html`<a class="lanstage-button lanstage-button--secondary" href="${r.fix.href}"
          >${r.fix.label}</a
        >`
      : "";
  return html`<li class="lanstage-list__row lanstage-livedata__row">
    ${dot(r.tone)}
    <div class="lanstage-list__main">
      <div class="lanstage-list__title">${r.title}</div>
      <div class="lanstage-list__meta">${r.meta}</div>
    </div>
    ${fix}
  </li>`;
}

function fold(label: Html | string, rows: readonly LiveRow[]): Html {
  return html`<details class="lanstage-livedata__fold">
    <summary>${dot("ok")}<span>${label}</span></summary>
    <ul>
      ${rows.map((r) => html`<li><b>${r.title}</b><span>${r.meta}</span></li>`)}
    </ul>
  </details>`;
}

function badge(c: ViewContext, data: LiveData, live: boolean): Html | "" {
  const { t } = c;
  const down = data.rows.filter((r) => r.tone === "down").length;
  const late = data.rows.filter((r) => r.tone === "late").length;
  const n = live ? down : down + late;
  if (n === 0) return "";
  const text = live ? counted(t, "ld.problems", n, { n }) : t("ld.to_fix", { n });
  return html`<span class="lanstage-badge lanstage-badge--${down > 0 ? "down" : "late"}"
    >${text}</span
  >`;
}

function footer(c: ViewContext, data: LiveData, o: CardOptions): Html {
  const { t } = c;
  const off =
    data.off.length === 0
      ? ""
      : html`<p class="lanstage-small lanstage-muted lanstage-livedata__off">
          ${t("ld.not_used", { list: data.off.join(", ") })}
        </p>`;
  const sample =
    o.live || o.sampleHref === null
      ? ""
      : html`<p class="lanstage-livedata__sample">
          <a class="lanstage-button lanstage-button--secondary" href="${o.sampleHref}"
            >${t("ld.sample")}</a
          >
          <span class="lanstage-small lanstage-muted">${t("ld.sample_hint")}</span>
        </p>`;
  return html`${off}${sample}`;
}

export function liveDataCard(c: ViewContext, data: LiveData, o: CardOptions): Html {
  const { t } = c;
  const card = (cls: string, body: Html) =>
    html`<section${attrs({ class: `lanstage-card lanstage-livedata${cls}`, "aria-label": t("ld.title") })}>${body}</section>`;
  const n = data.ok.length;
  if (data.rows.length === 0) {
    const label = html`<b>${t("ld.title")}</b> · ${counted(t, "ld.all", n, { n })}`;
    return card(" lanstage-livedata--one", html`${fold(label, data.ok)}${footer(c, data, o)}`);
  }
  const others = n === 0 ? "" : fold(counted(t, "ld.others", n, { n }), data.ok);
  return card(
    "",
    html`<h2 class="lanstage-card__title">${t("ld.title")} ${badge(c, data, o.live)}</h2>
      <ul class="lanstage-list lanstage-livedata__list">
        ${data.rows.map((r) => problem(c, r))}
      </ul>
      ${others}${footer(c, data, o)}`,
  );
}

/**
 * The card as the Live page holds it: in its own `data-live` part, so it follows the feeds, with
 * the first zone's sample preview for who may preview a zone.
 */
export function liveDataPart(
  c: ViewContext,
  data: LiveData,
  zones: readonly ZoneSummary[],
  live: boolean,
): Html {
  const first = zones[0];
  const sampleHref =
    first !== undefined && c.rights.has(ZONES)
      ? `${STUDIO}zones/${encodeURIComponent(first.key)}?sample=1`
      : null;
  return html`<div data-live="live-data">${liveDataCard(c, data, { live, sampleHref })}</div>`;
}
