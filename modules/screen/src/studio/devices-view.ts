/**
 * The Devices page (step 3 plan O4, E2, E3, E10; mockup 07): the fleet at a glance, each screen
 * with its live view, where it is and what it shows now, and what to do. On a wide desk (from
 * 1440 px, as Settings' last changes) a Recent panel sits beside it.
 */
import { askAttrs, attrs, emptyState, html, notice, statusChip } from "@lanstage/ui";
import type { Html, Slot } from "@lanstage/ui";
import { problemsOf, shownZone, uplinkDown } from "./help.js";
import type { SeenDevice } from "./help.js";
import { counted } from "./messages.js";
import type { MessageKey } from "./messages.js";
import { nowShowing } from "./now-line.js";
import { commandButton, pairedPanel, setupGuide } from "./paired-view.js";
import { ago, clockDay, clockTime, online, since, thumb } from "./views.js";
import type { ViewContext, ZoneSummary } from "./views.js";
import type { ZoneRecord } from "../push/store.js";

/** Each zone's composed state by its key, for what its screens show now. */
export type ZoneStates = ReadonlyMap<string, ZoneRecord | null>;
type Fleet = { zones: readonly ZoneSummary[]; all: readonly SeenDevice[]; states: ZoneStates };

const portraitOf = (d: SeenDevice): boolean => {
  const v = d.health?.viewport;
  return v !== undefined && v.height > v.width;
};

/** "Main · sound on", "mirrors Hall left · silent" or "no zone · paired 10 min ago", then its size. */
function placeLine(c: ViewContext, d: SeenDevice, { zones, all }: Omit<Fleet, "states">): string {
  const { t } = c;
  const zoneName = (key: string) => zones.find((z) => z.key === key)?.name ?? key;
  const m = d.mirror_of;
  const parts: string[] = [];
  if (d.zone_key !== null) {
    parts.push(t("device.zone", { zone: zoneName(d.zone_key) }));
    const sound = zones.find((z) => z.key === d.zone_key)?.sound;
    // Only the zone's named sound device plays; a mirror never does (contracts/screen.md, Zones).
    const on = sound?.enabled === true && sound.device_id === d.id;
    parts.push(t(on ? "device.sound" : "device.sound_off"));
  } else if (m === null) {
    parts.push(t("device.unassigned"));
    if (d.paired_at) parts.push(t("device.paired", { ago: since(t, d.paired_at, c.nowMs) }));
  } else {
    parts.push(
      "zone_key" in m
        ? t("device.mirrors_zone", { zone: zoneName(m.zone_key) })
        : t("device.mirrors_device", {
            device: all.find((o) => o.id === m.device_id)?.name ?? m.device_id,
          }),
      t("device.silent"),
    );
  }
  const v = d.health?.viewport;
  if (v) {
    const size = `${v.width}×${v.height}`;
    parts.push(v.height > v.width ? t("device.portrait", { size }) : size);
  }
  return parts.join(" · ");
}

/** A help step in words; the restart step names the start address only when the event has one. */
const step = (c: ViewContext, key: MessageKey): string =>
  key === "help.offline.restart" && c.startUrl === null
    ? c.t("help.offline.restart_plain")
    : c.t(key, { url: c.startUrl ?? "" });

function statusPart(c: ViewContext, d: SeenDevice, fleet: Fleet): Html {
  const { t } = c;
  const h = d.health;
  const on = h?.online === true;
  const dot = html`<span
    class="lanstage-studio-dot lanstage-studio-dot--${on ? "ok" : "down"}"
    role="img"
    aria-label="${on ? t("device.online") : t("device.offline")}"
  ></span>`;
  // Named by the device and flag: the page's refresh replaces a part only when its markup changed,
  // which would close an open tooltip and drop the focus.
  const flags = (h?.flags ?? []).map((f) => {
    const flag = f === "clock_drift" ? "clock_drift" : "shared_token";
    const words = [t(`device.flag.${flag}`), t(`device.flag.${flag}.tip`)] as const;
    return statusChip("degraded", ...words, `${d.id}-${flag}`);
  });
  const zone = shownZone(d, fleet.all);
  const what = zone === null ? null : nowShowing(t, fleet.states.get(zone), portraitOf(d), c.nowMs);
  // An offline screen keeps drawing the last state it got, so it shows what that state shows.
  const shows =
    zone === null
      ? t("device.now_name")
      : what === null
        ? ""
        : t(on ? "device.now" : "device.last", { what });
  const lag = h?.state_lag ?? 0;
  const seen = h?.last_seen_at ?? null;
  const state = [
    on || seen === null
      ? ago(t, seen, c.nowMs)
      : t("device.offline_for", { time: clockDay(seen, c.nowMs, c.timeZone) }),
    lag > 0
      ? counted(t, "device.behind", lag)
      : h?.state_lag === undefined
        ? ""
        : t("device.up_to_date"),
  ].filter(Boolean);
  const problems = problemsOf(d, fleet.all, c.nowMs);
  const help =
    problems.length === 0
      ? ""
      : html`<details class="lanstage-studio-help" ${attrs({ open: !on })}>
          <summary>${t("help.title")}</summary>
          ${problems.map(
            (p) =>
              html`<p>
                  ${t(p.title, { device: d.name, since: seen ? clockDay(seen, c.nowMs, c.timeZone) : "" })}
                </p>
                <ol>
                  ${p.steps.map((s) => html`<li>${step(c, s)}</li>`)}
                </ol>`,
          )}
        </details>`;
  // Two live parts: the state line counts seconds, so it changes on nearly every refresh, and
  // the chips must sit apart from it to keep their tooltip and focus (static/studio.js).
  return html`<div class="lanstage-studio-device__status">
    <div ${attrs({ "data-live": `device-${d.id}` })}>
      <h2 class="lanstage-studio-device__name">${dot}${d.name}</h2>
      ${flags.length > 0 ? html`<p class="lanstage-cluster">${flags}</p>` : ""}
    </div>
    <div ${attrs({ "data-live": `device-${d.id}-state` })}>
      <p class="lanstage-small lanstage-muted">${placeLine(c, d, fleet)}</p>
      ${shows ? html`<p class="lanstage-small">${shows}</p>` : ""}
      <p class="lanstage-small lanstage-muted">${state.join(" · ")}</p>
      ${help}
    </div>
  </div>`;
}

/** Identify, Reload and Assign; Assign opens the name and what it shows. */
function deviceActions(c: ViewContext, d: SeenDevice, { zones, all }: Fleet): Slot {
  const { t } = c;
  if (!c.rights.has("screen.devices.write")) return "";
  const api = `/api/screen/devices/${encodeURIComponent(d.id)}`;
  const current =
    d.zone_key !== null
      ? `zone:${d.zone_key}`
      : d.mirror_of && "device_id" in d.mirror_of
        ? `device:${d.mirror_of.device_id}`
        : d.mirror_of
          ? `mirror-zone:${d.mirror_of.zone_key}`
          : "";
  const opt = (value: string, label: string) =>
    html`<option${attrs({ value, selected: value === current })}>${label}</option>`;
  // Only screens with a zone are offered as a new mirror; the one it mirrors now stays a choice
  // either way, so the form never reads as "nothing" for a screen that shows something.
  const mirrorable = all.filter(
    (o) => o.id !== d.id && (o.zone_key !== null || current === `device:${o.id}`),
  );
  const shows = [
    opt("", t("device.shows_none")),
    ...zones.map((z) => opt(`zone:${z.key}`, t("device.shows_zone", { zone: z.name }))),
    ...mirrorable.map((o) => opt(`device:${o.id}`, t("device.shows_mirror", { device: o.name }))),
    ...(current.startsWith("mirror-zone:") ? [opt(current, placeLine(c, d, { zones, all }))] : []),
  ];
  const unassigned = current === "";
  const id = `lanstage-studio-${d.id}`;
  return html`<div class="lanstage-card__foot lanstage-studio-device__actions">${commandButton(c, d, "identify")}${commandButton(c, d, "test_pattern")}${commandButton(c, d, "reload")}<details class="lanstage-studio-assign"><summary class="lanstage-button lanstage-button--${unassigned ? "primary" : "secondary"} lanstage-button--sm">${t(unassigned ? "device.assign" : "device.edit")}</summary><form class="lanstage-form"${attrs({ "data-device": d.id, "data-done": t("device.saved") })}><div class="lanstage-field"><label class="lanstage-field__label" for="${id}-name">${t("device.name")}</label><input${attrs({ class: "lanstage-input", id: `${id}-name`, name: "name", value: d.name, required: true, maxlength: 80 })}></div><div class="lanstage-field"><label class="lanstage-field__label" for="${id}-shows">${t("device.shows")}</label><select class="lanstage-input" id="${id}-shows" name="shows">${shows}</select></div><div class="lanstage-cluster"><button class="lanstage-button lanstage-button--primary" type="submit">${t("device.save")}</button><button${attrs({ class: "lanstage-button lanstage-button--danger-ghost", type: "button", "data-call": "POST", "data-url": `${api}/revoke`, ...askAttrs({ title: t("device.revoke_ask", { device: d.name }), follows: t("device.revoke_follows"), loss: t("device.revoke_loss"), act: t("device.revoke_act", { device: d.name }) }) })}>${t("device.revoke")}</button></div></form></details></div>`;
}

/** Over plain http the kiosk cannot keep its cookies: the page script shows this (#783). */
export const insecureNotice = (c: ViewContext): Html =>
  html`<div data-insecure hidden>${notice({ kind: "warn", title: c.t("pair.insecure") })}</div>`;

function pairDialog(c: ViewContext, zones: readonly ZoneSummary[], venueOnly: boolean): Slot {
  const { t } = c;
  if (!c.rights.has("screen.devices.pair")) return "";
  const zoneOptions = [
    html`<option value="">${t("pair.no_zone")}</option>`,
    ...zones.map((z) => html`<option value="${z.key}">${z.name}</option>`),
  ];
  const field = (name: string, label: string, control: Html, hint?: string) =>
    html`<div class="lanstage-field">
      <label class="lanstage-field__label" for="lanstage-studio-pair-${name}">${label}</label
      >${control}${hint === undefined ? "" : html`<p class="lanstage-field__hint" id="lanstage-studio-pair-${name}-hint">${hint}</p>`}
    </div>`;
  return html`<dialog class="lanstage-studio-dialog" id="lanstage-studio-pair">
    <form class="lanstage-form" data-pair method="dialog">
      <h2 class="lanstage-card__title">${t("pair.title")}</h2>
      ${insecureNotice(c)}${venueOnly ? html`<p class="lanstage-field__hint">${t("pair.restricted")}</p>` : ""}
      ${field("code", t("pair.code"), html`<input class="lanstage-input lanstage-studio-code" id="lanstage-studio-pair-code" name="code" required autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="9" aria-describedby="lanstage-studio-pair-code-hint" />`, t("pair.code_hint"))}
      ${field("name", t("pair.name"), html`<input class="lanstage-input" id="lanstage-studio-pair-name" name="name" required maxlength="80" aria-describedby="lanstage-studio-pair-name-hint" />`, t("pair.name_hint"))}
      ${field(
        "zone",
        t("pair.zone"),
        html`<select class="lanstage-input" id="lanstage-studio-pair-zone" name="zone_key">
          ${zoneOptions}
        </select>`,
      )}
      <p class="lanstage-field__error" data-pair-error role="alert" hidden></p>
      <div class="lanstage-cluster">
        <button class="lanstage-button lanstage-button--primary" type="submit">
          ${t("pair.submit")}</button
        ><button class="lanstage-button lanstage-button--ghost" type="button" data-close>
          ${t("pair.cancel")}
        </button>
      </div>
    </form>
  </dialog>`;
}

/** The page's actions at the right of its title. */
export function devicesActions(c: ViewContext): Slot {
  const { t } = c;
  if (!c.rights.has("screen.devices.pair")) return "";
  return html`<button
      class="lanstage-button lanstage-button--ghost"
      type="button"
      data-call="DELETE"
      data-url="/api/screen/pairing"
      ${attrs({ ...askAttrs({ title: t("devices.clear_codes_ask"), follows: t("devices.clear_codes_follows"), loss: t("devices.clear_codes_loss"), act: t("devices.clear_codes_act") }), "data-done": t("devices.cleared"), "data-stay": true })}
    >
      ${t("devices.clear_codes")}</button
    ><button class="lanstage-button lanstage-button--primary" type="button" data-open-pair>
      ${t("devices.pair")}
    </button>`;
}

/**
 * "4 screens · 3 online · 1 offline · all on the same player version": the versions are named
 * only when they differ, for support; the Pins tab names the one in effect.
 */
function summaryLine(c: ViewContext, devices: readonly SeenDevice[]): string {
  const { t } = c;
  const on = online(devices);
  const total = devices.length;
  const parts = [counted(t, "devices.summary", total, { total, online: on, offline: total - on })];
  const versions = [
    ...new Set(devices.flatMap((d) => (d.health?.bundle_version ? [d.health.bundle_version] : []))),
  ].sort();
  if (versions.length === 1) parts.push(t("devices.bundle"));
  if (versions.length > 1) parts.push(t("devices.bundles", { versions: versions.join(", ") }));
  return parts.join(" · ");
}

/**
 * Recent: pairings and screens going offline, from the devices' own times, newest first. The
 * audit log's lines (who assigned what) are tenants' to read, with a right of their own.
 */
function recentPanel(c: ViewContext, devices: readonly SeenDevice[]): Html {
  const { t } = c;
  const lines: [number, string, string][] = [];
  for (const d of devices) {
    if (d.paired_at)
      lines.push([Date.parse(d.paired_at), d.paired_at, t("recent.paired", { device: d.name })]);
    const seen = d.health?.last_seen_at;
    if (d.health?.online === false && seen) {
      lines.push([Date.parse(seen), seen, t("recent.offline", { device: d.name })]);
    }
  }
  const items = lines
    .sort((a, b) => b[0] - a[0])
    .slice(0, 8)
    .map(
      ([, iso, text]) =>
        html`<li>
          <span class="lanstage-muted lanstage-num">${clockTime(iso, c.timeZone)}</span
          ><span>${text}</span>
        </li>`,
    );
  return html`<section class="lanstage-card" data-live="devices-recent">
    <h2 class="lanstage-card__title">${t("devices.recent")}</h2>
    <p class="lanstage-card__desc">${t("devices.recent_desc")}</p>
    ${
      items.length === 0
        ? html`<p class="lanstage-muted lanstage-small">${t("devices.recent_none")}</p>`
        : html`<ul class="lanstage-history">
            ${items}
          </ul>`
    }
  </section>`;
}

export function devicesView(
  c: ViewContext,
  zones: readonly ZoneSummary[],
  devices: readonly SeenDevice[],
  states: ZoneStates,
  /** `paired`: the screen just paired (#783); `venueOnly`: the event's `screen_access` is restricted. */
  o: { paired?: string | undefined; venueOnly?: boolean } = {},
): Html {
  const { t } = c;
  const uplink = uplinkDown(devices);
  const fleet = { zones, all: devices, states };
  const summary = html`<div data-live="devices-summary">
    <p class="lanstage-muted lanstage-studio-summary">${summaryLine(c, devices)}</p>
    ${uplink ? notice({ kind: "down", title: t("devices.uplink_title"), text: t("devices.uplink_text") }) : ""}
  </div>`;
  const cards = devices.map((d) => {
    const zone = shownZone(d, devices);
    const view =
      zone === null
        ? html`<div class="lanstage-studio-thumb lanstage-studio-thumb--none">
            <p class="lanstage-studio-thumb__name">${d.name}</p>
            <p class="lanstage-small lanstage-muted">${t("device.not_assigned")}</p>
          </div>`
        : thumb(zone, t("device.preview", { device: d.name }), { portrait: portraitOf(d) });
    return html`<article class="lanstage-card lanstage-studio-device" id="device-${d.id}">
      ${view}${statusPart(c, d, fleet)}${deviceActions(c, d, fleet)}
    </article>`;
  });
  const list =
    devices.length === 0
      ? emptyState({
          icon: "monitor",
          title: t("devices.empty_title"),
          text: t("devices.empty_text"),
        })
      : html`<div class="lanstage-grid lanstage-studio-devices">${cards}</div>`;
  // Amendment 3 (docs/design/grids/04-devices.svg): the summary, the screens, then Recent in the
  // panel band under them at every width, never a column beside them.
  return html`${insecureNotice(c)}${pairedPanel(c, o.paired, devices)}${summary} ${list}
    <div class="lanstage-band">${setupGuide(c)}${recentPanel(c, devices)}</div>
    ${pairDialog(c, zones, o.venueOnly === true)}`;
}
