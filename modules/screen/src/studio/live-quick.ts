/**
 * Live's quick actions (#444; mockup 13, the crew remote): on a phone, the three things done most on
 * the floor, one tap each, below the zones. Each opens the page that already does it (the agenda's
 * Delay page, the Ticker tab, Content's Push now), so nothing here acts on its own.
 */
import { html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { AgendaItem } from "../compose/widgets.js";
import { STUDIO } from "./views.js";
import type { ViewContext } from "./views.js";

/**
 * What a delay should move: of the items running at `nowMs`, the one that started last, since a
 * long item (doors open all evening) usually holds a shorter one inside it, and the shorter one is
 * what the floor runs late on. A cancelled item never runs, nor one with no end: it is a moment,
 * as the rail counts it (railAt), else Delay could point at an item from hours or days ago.
 */
export function runningNow(items: readonly AgendaItem[] | null, nowMs: number): AgendaItem | null {
  const running = (items ?? []).filter(
    (i) =>
      i.status !== "cancelled" &&
      Date.parse(i.starts_at) <= nowMs &&
      i.ends_at !== null &&
      Date.parse(i.ends_at) > nowMs,
  );
  running.sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at));
  return running[0] ?? null;
}

const link = (href: string, label: string): Html =>
  html`<a class="lanstage-button lanstage-button--secondary" href="${href}">${label}</a>`;

export function quickActions(c: ViewContext, running: AgendaItem | null): Html | "" {
  const { t } = c;
  const actions: Html[] = [];
  if (c.rights.has("agenda.items.write")) {
    actions.push(
      running === null
        ? html`${link("/agenda/", t("live.delay_now"))}
            <p class="lanstage-small lanstage-muted">${t("live.delay_none")}</p>`
        : link(`/agenda/items/${encodeURIComponent(running.id)}/delay`, t("live.delay_now")),
    );
  }
  if (c.rights.has("screen.ticker.write"))
    actions.push(link(`${STUDIO}ticker`, t("live.ticker_now")));
  if (c.rights.has("screen.push.write"))
    actions.push(link(`${STUDIO}content#push`, t("live.push_now")));
  if (actions.length === 0) return "";
  return html`<section class="lanstage-card lanstage-studio-quick">
    <h2 class="lanstage-card__title">${t("live.quick")}</h2>
    <div class="lanstage-studio-quick__actions">${actions}</div>
  </section>`;
}
