/**
 * What every depth of the Theme studio shares (plan issue-784 D2, D3, D17; pack sheets 1, 2 and
 * 5): the live preview column (the screen on top, the phone and a hub page side by side, the chips
 * that try how busy the screen is and the time of day) and the title row (saved, Export, Import,
 * Preview on a screen, Publish). static/studio-live.js and studio-previews.js keep the column
 * live; parts marked `data-refresh` are drawn again after each save, the rest stays as it is.
 */
import { saveMineButton, saveMineDialog } from "./studio-mine.js";
import { attrs, html, icon } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { contrastRatio } from "./contrast.js";
import { fitLine, fitState } from "./fit-check.js";
import { screenButton, screenDialog, screenNotice } from "./studio-screen.js";
import { fillTokens } from "./tokens.js";
import { STUDIO, actionButton, status } from "./studio-views.js";
import type { StudioState } from "./studio-views.js";

/** The two hub frames: the same hub page, as a phone and as a desktop draws it. */
const HUBS: [string, string][] = [
  ["phone", "Phone"],
  ["page", "Hub page"],
];

const CHIPS: [string, string, [string, string][]][] = [
  [
    "scene",
    "How busy",
    [
      ["quiet", "Quiet"],
      ["building", "Building"],
      ["live", "Live"],
    ],
  ],
  [
    "daypart",
    "Time of day",
    [
      ["morning", "Morning"],
      ["day", "Day"],
      ["late", "Late night"],
    ],
  ],
];

const draftQuery = (v: number | undefined): string =>
  v === undefined ? "" : `?lanstage_theme=draft&v=${v}`;

/**
 * The screen is the real player of one of the event's zones (screen's virtual screen) at 1920 ×
 * 1080, scaled down whole, so it lays out exactly as a paired screen does; static/studio-previews.js
 * gives it the draft. The Studio's sample screen stands in where no zone can be read.
 */
function screenFrame(state: StudioState, v: number | undefined): Html {
  const t = state.screenTheme;
  const fallback = `${STUDIO}preview/screen${draftQuery(v)}`;
  return html`<figure class="lanstage-studio-preview lanstage-studio-preview--screen"><div class="lanstage-studio-preview__head"><figcaption class="lanstage-small lanstage-muted">Screen <span class="lanstage-studio-zone"></span></figcaption><select class="lanstage-input lanstage-studio-zones" aria-label="Zone" hidden></select><button class="lanstage-button lanstage-button--secondary lanstage-button--sm lanstage-studio-full-close" type="button" data-action="preview-close">${icon("close")}Close</button></div><div class="lanstage-studio-preview__box"><iframe${attrs({ class: "lanstage-studio-preview__frame", title: "Screen preview", "data-preview": true, "data-screen-preview": true, "data-fallback-src": fallback, "data-tokens-css-url": t?.tokens_css_url, "data-css-url": t?.css_url ?? undefined, "data-logo-url": t?.logo_url ?? undefined, "data-templates": t === undefined ? undefined : JSON.stringify(t.templates), "data-layouts": t === undefined ? undefined : JSON.stringify(t.layouts), "data-backdrop": t === undefined ? undefined : JSON.stringify(t.backdrop), tabindex: "-1" })}></iframe></div><button class="lanstage-studio-tap" type="button" data-action="preview">${icon("monitor")}Tap to open full size</button></figure>`;
}

const hubFrame = ([surface, label]: [string, string], v: number | undefined): Html =>
  html`<figure${attrs({ class: `lanstage-studio-preview lanstage-studio-preview--${surface}` })}><div class="lanstage-studio-preview__box"><iframe${attrs({ class: "lanstage-studio-preview__frame", "data-surface": surface, src: `${STUDIO}preview/hub${draftQuery(v)}`, title: `${label} preview`, "data-preview": true, tabindex: "-1" })}></iframe></div><figcaption class="lanstage-small lanstage-muted">${label}</figcaption></figure>`;

/**
 * What a chip row says when the draft's background cannot answer it (#895): a theme may keep the
 * stage still with the hype (`backdrop.hype: false`) or all day (`backdrop.daylight: false`), and
 * a chip that changes nothing must not sit there clickable.
 */
const STILL: Record<string, string> = {
  scene: "This look keeps its background the same however busy it is.",
  daypart: "This look keeps its background the same all day.",
};

/**
 * The chips the preview tries a moment with: only the frames change, never the draft (D21). Drawn
 * again after each save, as the background's switches on Make it yours may change what answers.
 */
function chips(state: StudioState): Html {
  const backdrop = state.screenTheme?.backdrop;
  const still = (name: string): boolean =>
    name === "scene" ? backdrop?.hype === false : backdrop?.daylight === false;
  return html`<div class="lanstage-studio-chips" data-refresh="chips">
    ${CHIPS.map(
      ([name, label, options]) =>
        html`<fieldset${attrs({ class: "lanstage-studio-chips__row", disabled: still(name) })}>
          <legend class="lanstage-small lanstage-muted">${label}</legend>
          <span class="lanstage-studio-segments"
            >${options.map(
              ([value, text]) =>
                html`<label class="lanstage-studio-segment"><input${attrs({ type: "radio", name: `lanstage-live-${name}`, value, disabled: still(name) })}>${text}</label>`,
            )}</span
          >
          ${still(name) ? html`<p class="lanstage-small lanstage-muted">${STILL[name]}</p>` : ""}
        </fieldset>`,
    )}
  </div>`;
}

/** On a phone one frame shows at a time (sheet 1, 390 px); studio-previews.css reads the choice. */
const frameSwitch = html`<span
  class="lanstage-studio-segments lanstage-studio-surfaces"
  role="radiogroup"
  aria-label="Preview"
  >${[["screen", "Screen"], ...HUBS].map(
    ([surface, label]) =>
      html`<label class="lanstage-studio-segment"><input${attrs({ type: "radio", name: "lanstage-studio-surface", value: surface, checked: surface === "screen" })}>${label}</label>`,
  )}</span
>`;

/**
 * What the screen preview breaks (#1007): static/studio-guard.js runs the screens' layout guard on
 * the drawn screen and lists it here. A warning only: Publish stays open.
 */
const guardNotice = html`<div
  class="lanstage-notice lanstage-notice--warn lanstage-studio-guard"
  role="status"
  data-layout-guard
  hidden
>
  ${icon("warn")}
  <div class="lanstage-notice__body">
    <p class="lanstage-notice__title">This look breaks the screen's layout</p>
    <ul class="lanstage-studio-problems" data-layout-guard-list></ul>
    <p class="lanstage-small">Publishing still works, but every screen will show it like this.</p>
  </div>
</div>`;

/** The sizes an imported package is checked at: CI's layout guard run's (#1592). */
export const FIT_SIZES = "1920 × 1080, 2560 × 1440 and 1080 × 1920";

/**
 * The fit check of an imported package (#1592, fit-check.ts): while it waits, static/studio-fit.js
 * draws the draft at the guard's sizes and stores what it found; then what failed, by box and size.
 * Publish waits for a clean check (studio-previews.js reads `data-fit-check`).
 */
function fitNotice(state: StudioState): Html | string {
  const d = state.draft;
  const fit = d === undefined ? null : fitState(d);
  if (d === undefined || fit === null || fit.state === "passed") return "";
  if (fit.state === "pending") {
    // prettier-ignore
    return html`<div class="lanstage-notice lanstage-notice--info lanstage-studio-fit" role="status" data-fit-check="pending" ${attrs({ "data-fit-version": d.draft_version })}>${icon("info")}<div class="lanstage-notice__body"><p class="lanstage-notice__title">Checking the imported theme</p><p class="lanstage-small" data-fit-say>Its text and glows on the screens at ${FIT_SIZES}. Publish waits for the check; keep this page open.</p></div></div>`;
  }
  // prettier-ignore
  return html`<div class="lanstage-notice lanstage-notice--error lanstage-studio-fit" role="status" data-fit-check="failed">${icon("warn")}<div class="lanstage-notice__body"><p class="lanstage-notice__title">The imported theme cuts text or glows</p><ul class="lanstage-studio-problems">${fit.problems.map((p) => html`<li>${fitLine(p)}</li>`)}</ul><p class="lanstage-small">It can't be published like this. Fix it in the package, then import the package again.</p></div></div>`;
}

export function previewColumn(state: StudioState): Html {
  const v = state.draft?.draft_version;
  return html`<section
    class="lanstage-studio-column lanstage-studio-previews"
    aria-label="Live preview"
  >
    <p class="lanstage-studio-column__head">
      <span class="lanstage-overline">Live preview</span>
      <span class="lanstage-small lanstage-muted"
        >${v === undefined ? "What the event shows now" : "Follows your changes live"}</span
      >
    </p>
    ${frameSwitch}${screenFrame(state, v)}${guardNotice}
    <div data-refresh="fit">${fitNotice(state)}</div>
    ${chips(state)}
    <div class="lanstage-studio-previews__row">${HUBS.map((hub) => hubFrame(hub, v))}</div>
    ${v === undefined ? "" : screenButton}
  </section>`;
}

/**
 * A light look is one whose background reads better under black text than under white: judged on
 * the colours, not the brand's `scheme`, which an advanced draft's tokens may contradict.
 */
function isLight(background: string): boolean {
  return contrastRatio(background, "#000000") > contrastRatio(background, "#ffffff");
}

const discardDialog = html`<dialog
  class="lanstage-studio-dialog"
  id="lanstage-studio-discard"
  aria-labelledby="lanstage-studio-discard-title"
>
  <h2 id="lanstage-studio-discard-title" class="lanstage-card__title">Discard the draft?</h2>
  <p>Its changes and files are dropped. Every screen and page keeps the published theme, as now.</p>
  <div class="lanstage-studio-row lanstage-studio-dialog__actions">
    ${actionButton("Keep editing", { "data-action": "dialog-close" })}
    ${actionButton("Discard the draft", { "data-action": "discard" }, "danger")}
  </div>
</dialog>`;

/**
 * The light-scheme warning (design sheet 6; Q11 b of docs/design/README.md: warn only, the dark
 * variant for screens comes later). Asked once, before the publish itself.
 */
// On every draft page, though only a light draft's Publish opens it: a save without a reload can
// turn the draft light, and the refreshed Publish then asks.
const lightDialog = html`<dialog
  class="lanstage-studio-dialog"
  id="lanstage-studio-light"
  aria-labelledby="lanstage-studio-light-title"
>
  <h2 id="lanstage-studio-light-title" class="lanstage-card__title">
    A light look on venue screens
  </h2>
  <p>
    This draft is light. In a dark hall a light screen is bright and tiring, and it lights the room.
    Phones and organiser pages are fine.
  </p>
  <div class="lanstage-studio-row lanstage-studio-dialog__actions">
    ${actionButton("Keep editing", { "data-action": "dialog-close" })}
    ${actionButton("Publish as it is", { "data-action": "publish" }, "primary")}
  </div>
</dialog>`;

/** Import (D17): a package zip replaces the draft, or starts one. */
const importControl = html`<form class="lanstage-studio-import" data-action="import">
  <label class="lanstage-button lanstage-button--secondary" for="lanstage-studio-import"
    >${icon("plus")}Import</label
  ><input${attrs({ class: "lanstage-studio-file", type: "file", id: "lanstage-studio-import", name: "import", accept: ".zip,application/zip" })}>
</form>`;

/**
 * The title row and the dialogs it opens; on a phone the row sits above the bottom bar too.
 * `where` is where the draft stands, the body's first line: the page description says what the
 * page is for (docs/design, decision 8).
 */
export function depthFrame(state: StudioState, viewerId: string | undefined) {
  const d = state.draft;
  const where = html`<div data-refresh="status">${status(state, viewerId)}</div>`;
  if (d === undefined) return { where, actions: importControl, extra: html`` };
  const colors = fillTokens(d.manifest.tokens ?? {}).colors;
  const errors = state.problems.some((p) => p.severity === "error");
  // An imported package waits for its fit check too; studio-previews.js releases both holds.
  const fit = fitState(d);
  const held = !errors && (state.cssChanged || (fit !== null && fit.state !== "passed"));
  const light = isLight(colors.background ?? "#000000");
  const publish = actionButton(
    "Publish",
    {
      "data-action": light ? "light-ask" : "publish",
      "data-needs-preview": held,
      disabled: errors || held,
    },
    "primary",
  );
  const saved = html`<span
    class="lanstage-studio-saved lanstage-small lanstage-muted"
    aria-live="polite"
    >${icon("check")}Saved</span
  >`;
  const exportLink = html`<a
    class="lanstage-button lanstage-button--secondary"
    href="/api/theming/draft/package"
    download
    >${icon("download")}Export</a
  >`;
  return {
    where,
    // Twice: in the title row, and on a phone in the row above the bottom bar (sheet 6).
    actions: html`<span class="lanstage-cluster" data-refresh="actions"
      >${saved}${saveMineButton}${exportLink}${importControl}${publish}</span
    >`,
    extra: html`<div class="lanstage-studio-pendbar" data-refresh="pendbar">
        ${actionButton(html`${icon("monitor")}Preview`, { "data-action": "preview" })}${publish}
      </div>
      ${screenNotice}${discardDialog}${lightDialog}${screenDialog}${saveMineDialog}`,
  };
}

/** Discard (sheet 6): under the controls, apart from Publish, a quiet danger link that asks first. */
export function discardView(state: StudioState): Html {
  const back =
    state.current > 0 ? "goes back to the published theme" : "keeps the event profile's look";
  return html`<div class="lanstage-studio-discard">
    <button type="button" class="lanstage-studio-danger-link" data-action="discard-ask">
      Discard draft…
    </button>
    <p class="lanstage-small lanstage-muted">
      Drops the draft's changes and ${back}. It asks first.
    </p>
  </div>`;
}
