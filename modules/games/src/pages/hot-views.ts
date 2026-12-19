/** The Hot games tab's card (the pack's sheet 06): a slider and chips, no typed numbers, and the preview. */
import { attrs, html, notice } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { whenLabel } from "./crew-data.js";
import { PREFIX } from "./crew-kit.js";

export interface Tried {
  surges: boolean;
  threshold: number;
  rise: string;
  cooldown: number;
}

/** `GET /api/games/surges/preview` (contracts/games.md, The preview). */
export interface Preview {
  from: string;
  to: string;
  games: { game: { id: string; name: string }; surges: number }[];
  surges: { game: { id: string; name: string }; started_at: string; players: number }[];
}

const RISES: [string, string][] = [
  ["off", "Off"],
  ["2", "+2 in 10 min"],
  ["4", "+4 in 10 min"],
];
const COOLDOWNS: [number, string][] = [
  [15, "15 min"],
  [30, "30 min"],
  [60, "1 h"],
  [120, "2 h"],
];
/** The slider's reach (sheet 06); a value saved above it widens it. */
const SLIDER_MAX = 30;

const minutesLabel = (m: number): string =>
  m % 60 === 0 ? `${m / 60} h` : m > 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;

function chips(name: string, picks: [string, string][], value: string, off: boolean): Html {
  return html`<div class="lanstage-chips">
    ${picks.map(
      ([v, label]) =>
        html`<label class="lanstage-chip"
          ><input${attrs({ type: "radio", name, value: v, checked: v === value, disabled: off })} />
          ${label}</label
        >`,
    )}
  </div>`;
}

function previewPart(p: Preview | "unread" | null, unsaved: boolean, zone: string): Html {
  if (p === null) return html``;
  if (p === "unread")
    return notice({ kind: "warn", title: "The last 24 hours can't be replayed right now", text: "Try again in a minute." }); // prettier-ignore
  const n = p.surges.length;
  const from = Date.parse(p.from);
  const span = Date.parse(p.to) - from;
  const rate = n === 0 ? "none in the last 24 hours" : n === 1 ? "one in the last 24 hours" : `about one every ${Math.max(1, Math.round(24 / n))} hours`; // prettier-ignore
  const clock = (at: number) => whenLabel(new Date(at), zone).split(" ")[1];
  // One of 24 places along the day (games.css): no inline style passes the page's CSP.
  const place = (at: number) =>
    Math.min(23, Math.floor(Math.min(1, Math.max(0, (at - from) / span)) * 24));
  const marks = p.surges.map((s) => {
    const at = Date.parse(s.started_at);
    return html`<li class="gms-day__mark gms-at-${place(at)}">
      <span class="gms-day__dot" aria-hidden="true"></span
      ><span class="gms-day__time">${clock(at)}</span
      ><span class="gms-day__game">${s.game.name}</span>
    </li>`;
  });
  // A quiet day still reads as a day (the plan's empty preview): its hours every 6 h, no dots.
  const ticks =
    n > 0
      ? ""
      : [0, 6, 12, 18, 24].map(
          (h) =>
            html`<li class="gms-day__tick gms-tick-${h}" aria-hidden="true">
              ${clock(from + (h / 24) * span)}
            </li>`,
        );
  return html`<section class="gms-preview" aria-labelledby="gms-preview-title">
    <h3 class="gms-preview__title" id="gms-preview-title">The last 24 hours with these settings</h3>
    ${unsaved ? html`<p class="lanstage-badge lanstage-badge--late">Not saved yet</p>` : ""}
    <p class="gms-preview__count">
      <span class="lanstage-num gms-preview__n">${n}</span>
      <span class="gms-preview__words"
        ><span class="gms-preview__what">${n === 1 ? "hot game" : "hot games"}</span
        ><span class="lanstage-muted lanstage-small">${rate}</span></span
      >
    </p>
    <ol class="gms-day" aria-label="When games got hot">
      ${marks}${ticks}
    </ol>
  </section>`;
}

export function hotBody(o: {
  tried: Tried;
  unsaved: boolean;
  version: number | null;
  write: boolean;
  preview: Preview | "unread" | null;
  zone: string;
}): Html {
  if (o.version === null)
    return notice({ kind: "down", title: "The hot games settings can't be read right now", text: "Try again in a minute. Hot games keep the settings they have." }); // prettier-ignore
  const t = o.tried;
  // The preview replays what the controls send, so whoever may preview (the moderate right) may
  // move them; only saving takes the write right. Disabled controls would send nothing.
  const off = !o.write && o.preview === null;
  const max = Math.max(SLIDER_MAX, t.threshold);
  const cooldowns: [string, string][] = COOLDOWNS.some(([m]) => m === t.cooldown)
    ? COOLDOWNS.map(([m, l]) => [String(m), l])
    : [...COOLDOWNS, [t.cooldown, minutesLabel(t.cooldown)] as [number, string]]
        .sort((a, b) => a[0] - b[0])
        .map(([m, l]) => [String(m), l]);
  return html`<section class="lanstage-card gms-hot" aria-labelledby="gms-hot-title">
    <h2 class="lanstage-card__title" id="gms-hot-title">Hot games</h2>
    <p class="lanstage-card__desc">
      On the screens and to its followers, when many start playing one game.
    </p>
    <form
      method="post"
      action="${PREFIX}crew/hot"
      class="lanstage-form gms-hot__form"
      data-gms-preview
    >
      <input type="hidden" name="settings_version" value="${o.version}" />
      <div class="lanstage-field lanstage-field--check">
        <input type="hidden" name="surges" value="off" />
        <input${attrs({ class: "lanstage-switch", type: "checkbox", role: "switch", id: "gms-surges", name: "surges", value: "on", checked: t.surges, disabled: off })} />
        <label class="lanstage-field__label" for="gms-surges">Hot games on</label>
      </div>
      <div class="lanstage-field">
        <div class="lanstage-field__labelrow">
          <label class="lanstage-field__label" for="gms-threshold">Players it takes</label
          ><output class="lanstage-num gms-hot__value" for="gms-threshold">${t.threshold}</output>
        </div>
        <input${attrs({ class: "gms-range", id: "gms-threshold", type: "range", name: "surge_threshold", min: 2, max, step: 1, value: t.threshold, disabled: off })} />
        <div class="gms-range__ends lanstage-small lanstage-muted" aria-hidden="true">
          <span>2</span><span>${max}</span>
        </div>
      </div>
      <fieldset class="lanstage-field">
        <legend class="lanstage-field__label">Only while it is rising</legend>
        ${chips("surge_rise", RISES, t.rise, off)}
      </fieldset>
      <fieldset class="lanstage-field">
        <legend class="lanstage-field__label">Before the same game again</legend>
        ${chips("surge_cooldown_minutes", cooldowns, String(t.cooldown), off)}
      </fieldset>
      ${previewPart(o.preview, o.unsaved, o.zone)}
      <div class="lanstage-cluster">
        ${off ? "" : html`<button class="lanstage-button lanstage-button--secondary" type="submit" formmethod="get" formaction="${PREFIX}crew/hot">Show the last 24 hours</button>`}
        ${o.write ? html`<button class="lanstage-button lanstage-button--primary" type="submit">Save</button>` : ""}
      </div>
    </form>
  </section>`;
}
