/**
 * What the Studio's pages share, and the Live page (step 3 plan U7). Server-drawn from the same
 * reads the API answers; static/studio.js only acts through the API. A part marked `data-live` is
 * redrawn from a fresh read of the page every few seconds, so health stays current without
 * reloading the live views.
 */
import { attrs, dayLabel, emptyState, html } from "@lanstage/ui";
import type { Html, Slot } from "@lanstage/ui";
import { shownZone } from "./help.js";
import type { SeenDevice } from "./help.js";
import { counted } from "./messages.js";
import type { Translate } from "./messages.js";

export const STUDIO = "/admin/screen/";

export interface ZoneSummary {
  key: string;
  name: string;
  layout_id: string | null;
  /** Which screen of the zone plays its sound (contracts/screen.md, Zones). */
  sound?: { enabled: boolean; device_id: string | null };
}

/** What every page view reads besides its data. */
export interface ViewContext {
  t: Translate;
  rights: ReadonlySet<string>;
  nowMs: number;
  timeZone: string;
  /** The kiosk's start address, for the offline steps; null while the event has no hostname. */
  startUrl: string | null;
}

export const startUrlOf = (primaryHostname: string | null): string | null =>
  primaryHostname === null ? null : `https://${primaryHostname}/screen/`;

export const zoneFrame = (key: string): string => `/screen/zones/${encodeURIComponent(key)}`;

/**
 * A live view of a zone, loaded by the page script only while it is on screen (20 streams cap). A
 * portrait screen's view is the zone's portrait layout, drawn upright inside the same box.
 */
export function thumb(
  key: string,
  title: string,
  o: { href?: string; portrait?: boolean } = {},
): Html {
  const src = zoneFrame(key) + (o.portrait === true ? "?orientation=portrait" : "");
  const frame = html`<iframe${attrs({ "data-src": src, title, tabindex: -1 })}></iframe>`;
  const inner =
    o.portrait === true ? html`<div class="lanstage-studio-thumb__screen">${frame}</div>` : frame;
  const cls = `lanstage-studio-thumb${o.portrait === true ? " lanstage-studio-thumb--portrait" : ""}`;
  return o.href === undefined
    ? html`<div class="${cls}">${inner}</div>`
    : html`<a${attrs({ class: cls, href: o.href, target: "_blank", "aria-label": title })}>${inner}</a>`;
}

/** "3 s ago", "2 min ago": how long since `iso`. */
export function since(t: Translate, iso: string, nowMs: number): string {
  const s = Math.max(0, Math.round((nowMs - Date.parse(iso)) / 1000));
  if (s < 5) return t("ago.now");
  if (s < 60) return t("ago.s", { n: s });
  if (s < 3600) return t("ago.min", { n: Math.floor(s / 60) });
  return t("ago.h", { n: Math.floor(s / 3600) });
}

export function ago(t: Translate, iso: string | null, nowMs: number): string {
  return iso === null ? t("device.never_seen") : t("device.seen", { ago: since(t, iso, nowMs) });
}

export function clockTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso),
  );
}

/** "09:05" today, "Sat 14 Nov 23:40" on another day: an outage since yesterday is no fresh one. */
export function clockDay(iso: string, nowMs: number, timeZone: string): string {
  const day = dayLabel(iso, timeZone);
  const today = day === dayLabel(new Date(nowMs).toISOString(), timeZone);
  return today ? clockTime(iso, timeZone) : `${day} ${clockTime(iso, timeZone)}`;
}

export const online = (devices: readonly SeenDevice[]): number =>
  devices.filter((d) => d.health?.online).length;

/**
 * Live's actions at the right of its title, each with the look it has on its own tab: pairing is
 * Devices' main action there, so it is primary here too; the ticker opens its tab.
 */
export function liveActions(c: ViewContext): Slot {
  const { t } = c;
  return html`${c.rights.has("screen.ticker.write") ? html`<a class="lanstage-button lanstage-button--secondary" href="${STUDIO}ticker">${t("live.set_ticker")}</a>` : ""}${c.rights.has("screen.devices.pair") ? html`<a class="lanstage-button lanstage-button--primary" href="${STUDIO}devices#pair=">${t("live.pair")}</a>` : ""}`;
}

export function liveView<Z extends ZoneSummary>(
  c: ViewContext,
  zones: readonly Z[],
  devices: readonly SeenDevice[],
  /** Under each zone's count: its shape and the hold (shape-words.ts, remoteHold). */
  more: (z: Z) => Html | "" = () => "",
): Html {
  const { t } = c;
  const cards = zones.map((z) => {
    const here = devices.filter((d) => shownZone(d, devices) === z.key);
    const count =
      here.length === 0
        ? t("live.no_screens")
        : counted(t, "live.screens", here.length, { online: online(here), total: here.length });
    return html`<section class="lanstage-card lanstage-studio-zone">
      ${thumb(z.key, t("live.open", { zone: z.name }), { href: zoneFrame(z.key) })}
      <h2 class="lanstage-card__title">${z.name}</h2>
      <p class="lanstage-small lanstage-muted" ${attrs({ "data-live": `zone-${z.key}` })}>
        ${count}
      </p>
      ${more(z)}
    </section>`;
  });
  return zones.length === 0
    ? emptyState({
        icon: "monitor",
        title: t("live.empty_title"),
        // Who cannot add a zone (an archived event's crew) is not sent to add one (#1699).
        text: c.rights.has("screen.zones.write") ? t("live.empty_text") : t("zones.what"),
      })
    : html`<div class="lanstage-grid lanstage-studio-grid">${cards}</div>`;
}
