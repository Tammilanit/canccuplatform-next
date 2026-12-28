/**
 * The Ticker page (step 3 plan U8, L13; mockup 13): one line across every screen, set in a few
 * taps, so the same page is the phone remote. A form page (#1699): the line showing now as plain
 * text, a divider, and the form at a form's width, no box around either.
 */
import { attrs, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { TickerHeld, TickerHold } from "../ticker/held.js";
import type { TickerForCrew } from "../ticker/resolve.js";
import type { MessageKey } from "./messages.js";
import { clockTime } from "./views.js";
import type { ViewContext } from "./views.js";

const SOURCES: Record<string, MessageKey> = {
  admin: "ticker.from.admin",
  bot: "ticker.from.bot",
  window: "ticker.scheduled",
};

const WHO: Record<string, MessageKey> = {
  emergency: "ticker.held.emergency",
  urgent: "ticker.held.urgent",
  important: "ticker.held.important",
};

const endMs = (h: TickerHold) =>
  h.until === null ? Number.POSITIVE_INFINITY : Date.parse(h.until);

/** What stands in the ticker's place (#899): the line shows after it, never "on every screen". */
function heldNote(
  c: ViewContext,
  lineUntil: string | null,
  { held, zone_count }: TickerHeld,
): Html | "" {
  // The hold that ends last: the line shows everywhere once it ends.
  const last = held.reduce<TickerHold | undefined>(
    (a, b) => (a === undefined || endMs(b) > endMs(a) ? b : a),
    undefined,
  );
  if (last === undefined) return "";
  const { t } = c;
  const announcement = last.template === "announcement" || last.template === "ticker";
  const who = t(
    WHO[last.level ?? ""] ?? (announcement ? "ticker.held.announcement" : "ticker.held.other"),
  );
  const until =
    last.until === null
      ? t("ticker.held_for_now")
      : t("ticker.until", { time: clockTime(last.until, c.timeZone) });
  // A line that ends before the hold does never shows (the bot's `held_past`).
  const past = lineUntil !== null && Date.parse(lineUntil) <= endMs(last);
  const all = held.length >= zone_count;
  const zones = held.map((h) => h.zone_name).join(", ");
  const key: MessageKey = past
    ? all
      ? "ticker.held_past"
      : "ticker.held_past_on"
    : all
      ? "ticker.held"
      : "ticker.held_on";
  const text = t(key, { who, until, zones });
  return html`<p class="lanstage-small">${text}</p>`;
}

/**
 * Who set the line (#878, mockup 09 A): the person's name; for a line saved before Screen kept
 * it, only where it was set, never a guess.
 */
function setBy(c: ViewContext, now: TickerForCrew): string {
  if (now.set_by_name !== null) return c.t("ticker.set_by", { name: now.set_by_name });
  const source = now.source === null ? undefined : SOURCES[now.source];
  return source ? c.t(source) : "";
}

export function tickerView(c: ViewContext, now: TickerForCrew, held: TickerHeld): Html {
  const { t } = c;
  const showing =
    now.text === null
      ? html`<p class="lanstage-muted">${t("ticker.nothing")}</p>`
      : html`<p class="lanstage-studio-ticker-line">${t("ticker.showing", { text: now.text })}</p>
          <p class="lanstage-small lanstage-muted">
            ${[setBy(c, now), now.until ? t("ticker.until", { time: clockTime(now.until, c.timeZone) }) : t("ticker.no_end")].filter(Boolean).join(" · ")}
          </p>
          ${heldNote(c, now.until ?? null, held)}`;
  const choice = (value: string, key: MessageKey, checked = false) =>
    html`<label class="lanstage-studio-choice"
      ><input type="radio" name="for" value="${value}" ${attrs({ checked })} /> ${t(key)}</label
    >`;
  const clear =
    now.source === "admin" || now.source === "bot"
      ? html`<button${attrs({ class: "lanstage-button lanstage-button--danger-ghost", type: "button", "data-call": "DELETE", "data-url": "/api/screen/ticker", "data-done": t("ticker.clear_done") })}>${t("ticker.clear")}</button>`
      : "";
  const form = html`<form
    class="lanstage-form"
    data-ticker${attrs({ "data-time-zone": c.timeZone })}
  >
    <div class="lanstage-field">
      <label class="lanstage-field__label" for="lanstage-studio-ticker-text"
        >${t("ticker.text")}</label
      ><textarea
        class="lanstage-input"
        id="lanstage-studio-ticker-text"
        name="text"
        required
        maxlength="280"
        rows="2"
        aria-describedby="lanstage-studio-ticker-count"
      ></textarea>
      <p class="lanstage-field__hint" id="lanstage-studio-ticker-count" aria-live="polite">
        ${t("ticker.chars", { count: 0 })}
      </p>
    </div>
    <fieldset class="lanstage-studio-choices">
      <legend class="lanstage-field__label">${t("ticker.for")}</legend>
      ${choice("15", "ticker.15m")}${choice("60", "ticker.1h", true)}${choice("240", "ticker.4h")}${choice("at", "ticker.at")}${choice("none", "ticker.forever")}<input
        class="lanstage-input lanstage-studio-at"
        type="time"
        name="at"
        aria-label="${t("ticker.at")}"
      />
    </fieldset>
    <div class="lanstage-cluster">
      <button class="lanstage-button lanstage-button--primary lanstage-button--lg" type="submit">
        ${t("ticker.set")}</button
      >${clear}
    </div>
  </form>`;
  return html`<div class="lanstage-form-page">
    <section class="lanstage-form-section" data-live="ticker-now">${showing}</section>
    ${c.rights.has("screen.ticker.write") ? form : ""}
  </div>`;
}
