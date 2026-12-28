/**
 * The composer at Run the event → Announcements (mockup 05; contracts/moments.md, Announcements,
 * Pages): one form for every channel, a preview of each before anything goes out (U11), and the
 * live and scheduled ones beside it with Edit and Withdraw.
 */
import { html, notice } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { PREFIX, formKey } from "../page-kit.js";
import type { ZoneName } from "../page-kit.js";
import type { Icon, Placement } from "./chain.js";
import type { Channels, Level, RunItem } from "./store.js";
import type { Template } from "./templates.js";
import { freeVariables, own } from "./text.js";

/** What the form holds: the posted values again after a preview, or a template's. */
export interface ComposerState {
  title: string;
  body: string;
  level: Level;
  /** The level the form was drawn with: a placement or push still at its default follows a new
   * level, one the organiser changed stays (pages.ts, `stateOf`). */
  level_was: Level;
  placement: Placement;
  icon: Icon;
  channels: Channels;
  zones: string[];
  duration_seconds: number;
  item_id: string;
  when: "now" | "at" | "item";
  at_local: string;
  minutes_before: number;
  variables: Record<string, string>;
  template_key: string;
}

export interface Preview {
  title: string;
  body: string;
  regions: string[];
  line: string | null;
  push: { title: string; body: string; urgent: boolean } | null;
  discord: { text: string } | null;
  zones: string[];
}

const checked = (on: boolean) => (on ? html`checked` : "");
const selected = (on: boolean) => (on ? html`selected` : "");

/** A free placeholder's field says its name in words: `{place}` is "Place" (#1697). */
const varLabel = (v: string): string => {
  const w = v.replaceAll("_", " ");
  return `${w.charAt(0).toUpperCase()}${w.slice(1)}`;
};

function check(name: string, label: string, on: boolean, hint = ""): Html {
  return html`<div class="lanstage-field lanstage-field--check">
    <input
      class="lanstage-check"
      type="checkbox"
      id="${name}"
      name="${name}"
      value="true"
      ${checked(on)}
    />
    <label class="lanstage-field__label" for="${name}"
      >${label}${hint === "" ? "" : html` <span class="lanstage-muted lanstage-small">${hint}</span>`}</label
    >
  </div>`;
}

function radio(name: string, value: string, label: string, on: boolean): Html {
  return html`<label class="moments-choice"
    ><input type="radio" name="${name}" value="${value}" ${checked(on)} /> ${label}</label
  >`;
}

const LEVEL_CHOICES: [Level, string][] = [
  ["info", "Info"],
  ["important", "Important"],
  ["urgent", "Urgent"],
];
const PLACEMENT_CHOICES: [Placement, string][] = [
  ["rail", "Rail"],
  ["hero", "Hero"],
  ["full", "Full screen"],
];
const ICON_CHOICES: [Icon, string][] = [
  ["info", "Info"],
  ["wifi", "Wi-Fi"],
  ["food", "Food"],
  ["trophy", "Trophy"],
  ["clock", "Clock"],
  ["door", "Door"],
  ["search", "Lost and found"],
  ["megaphone", "Megaphone"],
];

function templateChips(templates: Template[], current: string, item: string): Html {
  const q = (key: string) =>
    `${PREFIX}announce?template=${encodeURIComponent(key)}${item === "" ? "" : `&item=${encodeURIComponent(item)}`}`;
  const chip = (key: string, name: string) =>
    html`<a
      class="lanstage-chip"
      href="${q(key)}"
      aria-current="${key === current ? "true" : "false"}"
      >${name}</a
    >`;
  return html`<nav class="lanstage-chips lanstage-chips--scroll" aria-label="Templates">
    ${templates.map((t) => chip(t.key, t.name))}${chip("", "Blank")}
  </nav>`;
}

export function composerForm(o: {
  state: ComposerState;
  templates: Template[];
  zones: string[];
  zoneName: ZoneName;
  items: RunItem[];
  timeZone: string;
  canSaveTemplate: boolean;
  previewed: boolean;
}): Html {
  const s = o.state;
  const vars = freeVariables(s.title, s.body);
  const option = (v: string, label: string, on: boolean) =>
    html`<option value="${v}" ${selected(on)}>${label}</option>`;
  const durations = [300, 600, 900, 1800, 3600].map((d) =>
    option(String(d), `${String(d / 60)} min`, d === s.duration_seconds),
  );
  return html`<form class="lanstage-form moments-form" method="post" action="${PREFIX}announce">
    ${formKey()}
    <input type="hidden" name="template_key" value="${s.template_key}" />
    <h2 class="lanstage-card__title">New announcement</h2>
    ${templateChips(o.templates, s.template_key, s.item_id)}
    <div class="lanstage-field">
      <label class="lanstage-field__label" for="title">Title</label
      ><input
        class="lanstage-input"
        id="title"
        name="title"
        maxlength="200"
        required
        value="${s.title}"
      />
    </div>
    <div class="lanstage-field">
      <label class="lanstage-field__label" for="body">Body (optional)</label
      ><textarea class="lanstage-input" id="body" name="body" maxlength="400" rows="2">
${s.body}</textarea>
      <p class="lanstage-small lanstage-muted">At most 60 and 140 characters once filled.</p>
      <details class="moments-more">
        <summary class="lanstage-small">Fill in details by itself</summary>
        <p class="lanstage-small lanstage-muted">
          Write one of these in the title or the body and it is filled in when sent: {item.title},
          {item.starts_at}, {item.starts_in}, {item.location}, {event.name}, and any {name} of your
          own, filled below.
        </p>
      </details>
    </div>
    ${vars.map(
      (v) =>
        html`<div class="lanstage-field">
          <label class="lanstage-field__label" for="var_${v}">${varLabel(v)}</label
          ><input
            class="lanstage-input"
            id="var_${v}"
            name="var_${v}"
            maxlength="60"
            value="${own(s.variables, v) ?? ""}"
          />
        </div>`,
    )}
    <div class="lanstage-field">
      <label class="lanstage-field__label" for="item_id">Run-of-show item</label>
      <select class="lanstage-input" id="item_id" name="item_id" aria-describedby="item_id-hint">
        ${option("", "None", s.item_id === "")}
        ${o.items.map((i) => option(i.id, `${i.title} (${clock(i.starts_at, o.timeZone)})`, i.id === s.item_id))}
      </select>
      <p class="lanstage-small lanstage-muted" id="item_id-hint">
        Fills in the item's name, time and place where the text asks for them.
      </p>
    </div>
    <input type="hidden" name="level_was" value="${s.level}" />
    <fieldset class="moments-fieldset" data-announce-level>
      <legend class="lanstage-field__label">Level</legend>
      <div class="moments-chips">
        ${LEVEL_CHOICES.map(([v, label]) => radio("level", v, label, s.level === v))}
      </div>
      <p class="lanstage-small lanstage-muted">
        Important: a break-in on the screens and a large card on phones. Urgent: the warning colour
        on every screen, pushed in quiet hours. Emergency is on On air (hold 2 s).
      </p>
    </fieldset>
    <fieldset class="moments-fieldset" data-announce-placement>
      <legend class="lanstage-field__label">Where on the screens</legend>
      <div class="moments-chips">
        ${PLACEMENT_CHOICES.map(([v, label]) => radio("placement", v, label, s.placement === v))}
      </div>
      <p class="lanstage-small lanstage-muted">
        Follows the level until you pick one. A hero too small for Important goes full screen.
      </p>
    </fieldset>
    <fieldset class="moments-fieldset">
      <legend class="lanstage-field__label">Icon</legend>
      <div class="moments-chips">
        ${ICON_CHOICES.map(([v, label]) => radio("icon", v, label, s.icon === v))}
      </div>
    </fieldset>
    <fieldset class="moments-fieldset">
      <legend class="lanstage-field__label">Channels</legend>
      ${check("ch_screen", "Screen card", s.channels.screen, "where you placed it, else the ticker line")}
      ${check("ch_ticker", "Ticker line", s.channels.ticker, "until it ends")}
      ${check("ch_discord", "Discord channel", s.channels.discord, "posted by the bot")}
      ${check("ch_push", "Push to phones", s.channels.push, "the Announcements topic; on for Important and Urgent")}
    </fieldset>
    <fieldset class="moments-fieldset">
      <legend class="lanstage-field__label">Zones (none ticked: every zone)</legend>
      ${o.zones.map((z) => check(`zone_${z}`, o.zoneName(z), s.zones.includes(z)))}
    </fieldset>
    <fieldset class="moments-fieldset">
      <legend class="lanstage-field__label">When</legend>
      ${radio("when", "now", "Now", s.when === "now")}
      ${radio("when", "at", "At a time", s.when === "at")}
      <input
        class="lanstage-input"
        type="datetime-local"
        name="at_local"
        aria-label="At (event time)"
        value="${s.at_local}"
      />
      ${radio("when", "item", "With the run-of-show item, minutes before its start:", s.when === "item")}
      <input
        class="lanstage-input moments-narrow"
        type="number"
        min="0"
        max="1440"
        name="minutes_before"
        aria-label="Minutes before"
        value="${String(s.minutes_before)}"
      />
      <p class="lanstage-small lanstage-muted">
        With an item it follows the item's delays; a cancelled item withdraws it.
      </p>
    </fieldset>
    <div class="lanstage-field">
      <label class="lanstage-field__label" for="duration">Shows for</label>
      <select class="lanstage-input" id="duration" name="duration_seconds">
        ${durations}
      </select>
    </div>
    <div class="lanstage-cluster">
      <button
        class="lanstage-button lanstage-button--${o.previewed ? "secondary" : "primary"}"
        type="submit"
        name="do"
        value="preview"
      >
        Preview
      </button>
      ${o.previewed ? html`<button class="lanstage-button lanstage-button--primary" type="submit" name="do" value="send">${s.when === "now" ? "Send" : "Schedule"}</button>` : ""}
      ${o.canSaveTemplate ? html`<button class="lanstage-button lanstage-button--ghost" type="submit" name="do" value="template">Save as template</button>` : ""}
    </div>
    <p class="lanstage-small lanstage-muted">Recorded with your name.</p>
  </form>`;
}

/** Each channel as it will go out, and the card in the real player (moments.js draws it). */
/** A title over its body, as two lines: joined on one, they read as one sentence (O13). */
const titled = (title: string, body: string): Html =>
  html`<p><strong>${title}</strong></p>
    ${body === "" ? "" : html`<p>${body}</p>`}`;

export function previewView(
  p: Preview,
  s: ComposerState,
  zone: string | undefined,
  zoneName: ZoneName,
): Html {
  const card = {
    title: p.title,
    body: p.body,
    level: s.level,
    placement: s.placement,
    icon: s.icon,
    starts_at: new Date().toISOString(),
    updated: false,
    ticker_line: p.line,
  };
  const player =
    zone === undefined || p.regions.length === 0
      ? ""
      : html`<div class="moments-preview__frame">
            <iframe
              src="/screen/zones/${encodeURIComponent(zone)}"
              title="Preview of ${zoneName(zone)}"
              data-announce-preview
              data-zone="${zone}"
              data-card="${JSON.stringify(card)}"
              data-chain="${JSON.stringify(p.regions)}"
              data-line="${p.line ?? ""}"
              data-urgent="${s.level === "urgent" ? "true" : ""}"
            ></iframe>
          </div>
          <p class="lanstage-small lanstage-muted" data-preview-note>
            The real player, with the event's theme, on ${zoneName(zone)}.
          </p>`;
  const row = (label: string, body: Html | string) =>
    html`<div class="moments-channel">
      <p class="moments-channel__label">${label}</p>
      ${body}
    </div>`;
  return html`<section class="lanstage-card moments-preview" aria-label="Preview">
    <h2 class="lanstage-card__title">Preview</h2>
    ${player}
    ${
      p.regions.length > 0
        ? row(
            "Screen card",
            html`${titled(p.title, p.body)}
              <p class="lanstage-small lanstage-muted">${p.regions.join(" → ")}</p>`,
          )
        : ""
    }
    ${p.line === null ? "" : row("Ticker line", html`<p>${p.line}</p>`)}
    ${
      p.discord === null
        ? ""
        : row(
            "Discord",
            html`<p class="moments-pre">${p.discord.text}</p>
              <p class="lanstage-small lanstage-muted">Posted by the bot.</p>`,
          )
    }
    ${
      p.push === null
        ? ""
        : row(
            "Push",
            html`${titled(p.push.title, p.push.body)}
              <p class="lanstage-small lanstage-muted">
                ${p.push.urgent ? "Urgent: delivered in quiet hours, over the cap." : "Held in quiet hours and over the cap."}
              </p>`,
          )
    }
    ${row(
      "Who hears about it",
      html`<p>
        ${String(p.zones.length)} zone${p.zones.length === 1 ? "" : "s"}
        (${p.zones.map(zoneName).join(", ")})${p.discord === null ? "" : " · the Discord channel"}${p.push === null ? "" : " · phones that follow Announcements"}
      </p>`,
    )}
  </section>`;
}

export const flash = (done?: string, error?: string): Html | string =>
  error
    ? notice({ kind: "down", title: "Not sent", text: error })
    : done
      ? notice({ kind: "ok", title: done })
      : "";

export function clock(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(iso));
}
