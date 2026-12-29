/**
 * The Pins page and the frozen banner (#265; plan #190 S9): what screens draw, what is pinned, by
 * whom and until when, and "Freeze for the event" (the API's freeze form with the event's end).
 * The banner sits on every Studio page while a pin has an end, for everyone who may read the pin.
 * The player bundle is "the screen software", current or held since a time, never its version
 * string, which is the platform's (#1699).
 */
import { attrs, dayLabel, html, notice, timeLabel } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { TenantContext } from "@lanstage/kit";
import type { Db } from "../db.js";
import { heldBundle } from "../pins/bundles.js";
import type { BundleStore } from "../pins/bundles.js";
import { readPin } from "../pins/store.js";
import type { PinRow, PinValues } from "../pins/store.js";
import type { Translate } from "./messages.js";
import type { ViewContext } from "./views.js";

const PIN_API = "/api/screen/pin";
const WRITE = "screen.bundle.write";

export interface InEffect {
  bundle_version: string;
  theme_revision: number;
}

/** "Sun 4 Jan 16:00", in the event's time zone: a freeze may end days from now. */
const when = (c: Pick<ViewContext, "timeZone">, iso: string) =>
  `${dayLabel(iso, c.timeZone)} ${timeLabel(iso, c.timeZone)}`;

const nameOf = (pin: PinRow) => pin.changed_by_name ?? pin.changed_by ?? "";

/**
 * The one sentence that says what is frozen, until when and by whom: from the pinned values, not
 * from what is in effect, since a side the pin leaves null still moves (a publish, a platform update).
 * `bundle` is the pinned one while it is kept: one that is not holds nothing, as screens then load
 * the platform's.
 */
function frozenText(
  c: Pick<ViewContext, "t" | "timeZone">,
  pin: PinRow,
  bundle: string | null,
): string | null {
  if (pin.until === null) return null;
  const revision = pin.theme_revision;
  const time = when(c, pin.until.toISOString());
  const name = nameOf(pin);
  if (bundle !== null && revision !== null) {
    return c.t("frozen.banner", { bundle, revision, time, name });
  }
  if (bundle !== null) return c.t("frozen.banner_bundle", { bundle, time, name });
  if (revision !== null) return c.t("frozen.banner_theme", { revision, time, name });
  // A timed pin that holds nothing: screens follow both, so nothing is frozen to warn about.
  return null;
}

/** The banner for the current tenant's pin, or nothing while no pin has an end. */
export async function frozenBanner(
  deps: { db: Db; bundles: Pick<BundleStore, "available"> },
  ctx: TenantContext,
  t: Translate,
): Promise<Html | ""> {
  const pin = await deps.db.tenant(readPin);
  const held = await heldBundle(deps.bundles, pin.bundle_version);
  const text = frozenText({ t, timeZone: ctx.time_zone }, pin, held);
  if (text === null) return "";
  return html`<div class="lanstage-studio-frozen">
    ${notice({ kind: "warn", title: t("frozen.title"), text })}
  </div>`;
}

/** Since when the screen software is held: the pin's last change, which kept it. */
const heldSince = (c: ViewContext, pin: PinRow): string =>
  pin.changed_at === null
    ? c.t("pins.software_kept")
    : c.t("pins.software_held", { time: when(c, pin.changed_at.toISOString()) });

function values(c: ViewContext, v: PinValues, held: string): [bundle: string, theme: string] {
  return [
    v.bundle_version === null ? c.t("pins.bundle_follows") : held,
    v.theme_revision === null
      ? c.t("pins.theme_follows")
      : c.t("pins.theme_value", { revision: v.theme_revision }),
  ];
}

function changedLine(c: ViewContext, pin: PinRow): string {
  if (pin.changed_at === null) return c.t("pins.never");
  const time = when(c, pin.changed_at.toISOString());
  return pin.changed_by === null
    ? c.t("pins.restored", { time })
    : c.t("pins.changed", { name: nameOf(pin), time });
}

/** Freeze and Unfreeze act at once; each is the other's way back, which Undo sends (#1603). */
const button = (label: string, body: unknown, back: unknown, done: string, primary: boolean) =>
  html`<button${attrs({ class: `lanstage-button lanstage-button--${primary ? "primary" : "secondary"}`, type: "button", "data-call": "PUT", "data-url": PIN_API, "data-body": JSON.stringify(body), "data-back-body": JSON.stringify(back), "data-done": done })}>${label}</button>`;

/** Freeze or Unfreeze, for holders of `screen.bundle.write`; a hint for everyone else. */
function freezeCard(c: ViewContext, pin: PinRow, endsAt: string | null | undefined): Html {
  const { t } = c;
  if (!c.rights.has(WRITE)) {
    return html`<p class="lanstage-small lanstage-muted">${t("pins.no_right")}</p>`;
  }
  if (pin.until !== null) {
    return html`<section class="lanstage-card">
      <h2 class="lanstage-card__title">${t("pins.frozen_title")}</h2>
      <p class="lanstage-card__desc">${t("pins.frozen_desc")}</p>
      <div class="lanstage-cluster">
        ${button(t("pins.unfreeze"), { freeze: false }, { freeze: true, until: pin.until }, t("pins.unfreeze_done"), false)}
      </div>
    </section>`;
  }
  const ends = endsAt ? Date.parse(endsAt) : NaN;
  // An event without an end, or one already past it, is asked for the freeze's end instead.
  const action =
    endsAt && ends > c.nowMs
      ? button(
          t("pins.freeze"),
          { freeze: true, until: endsAt },
          { freeze: false },
          t("pins.freeze_done"),
          true,
        )
      : html`<form class="lanstage-form" data-freeze${attrs({ "data-time-zone": c.timeZone })}>
          <div class="lanstage-field">
            <label class="lanstage-field__label" for="lanstage-studio-freeze-until"
              >${t("pins.freeze_until")}</label
            ><input
              class="lanstage-input"
              id="lanstage-studio-freeze-until"
              type="datetime-local"
              name="until"
              required
            />
          </div>
          <div class="lanstage-cluster">
            <button class="lanstage-button lanstage-button--primary" type="submit">
              ${t("pins.freeze")}
            </button>
          </div>
        </form>`;
  return html`<section class="lanstage-card">
    <h2 class="lanstage-card__title">${t("pins.freeze_title")}</h2>
    <p class="lanstage-card__desc">${t("pins.freeze_desc")}</p>
    ${action}
  </section>`;
}

export function pinsView(
  c: ViewContext,
  pin: PinRow,
  now: InEffect,
  endsAt: string | null | undefined,
): Html {
  const { t } = c;
  const theme =
    now.theme_revision === 0
      ? t("pins.theme_none")
      : t("pins.theme_value", { revision: now.theme_revision });
  // Screens draw the held software only while it is still kept (inEffect); else the platform's,
  // and Kept says the held one is gone instead of since when it is held.
  const kept = pin.bundle_version !== null && now.bundle_version === pin.bundle_version;
  const since = heldSince(c, pin);
  const [bundle, pinnedTheme] = values(c, pin, kept ? since : t("pins.software_gone"));
  const after =
    pin.restores === null
      ? ""
      : html`<dt>${t("pins.afterwards")}</dt>
          <dd>${values(c, pin.restores, t("pins.software_kept")).join(" · ")}</dd>`;
  const software = kept ? since : t("pins.software_current");
  return html`<div class="lanstage-studio-pins">
      <section class="lanstage-card" data-live="pins-now">
        <h2 class="lanstage-card__title">${t("pins.in_effect")}</h2>
        <p class="lanstage-card__desc">${t("pins.in_effect_desc")}</p>
        <dl class="lanstage-dl">
          <dt>${t("pins.bundle")}</dt>
          <dd>${software}</dd>
          <dt>${t("pins.theme")}</dt>
          <dd>${theme}</dd>
        </dl>
      </section>
      <section class="lanstage-card">
        <h2 class="lanstage-card__title">${t("pins.pinned")}</h2>
        <p class="lanstage-card__desc">${t("pins.pinned_desc")}</p>
        <dl class="lanstage-dl">
          <dt>${t("pins.bundle")}</dt>
          <dd>${bundle}</dd>
          <dt>${t("pins.theme")}</dt>
          <dd>${pinnedTheme}</dd>
          <dt>${t("pins.until")}</dt>
          <dd>${pin.until === null ? t("pins.no_end") : when(c, pin.until.toISOString())}</dd>
          ${after}
        </dl>
        <p class="lanstage-small lanstage-muted">${changedLine(c, pin)}</p>
      </section>
    </div>
    ${freezeCard(c, pin, endsAt)}`;
}
