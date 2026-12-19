/**
 * Pick a look (plan issue-784 D1, D9–D12; pack sheet 1): every preset with its schemes as
 * thumbnails, one click applying one to the draft (`PUT /api/theming/draft/preset`). The event's
 * logo and its plate stay whichever is picked, so the thumbnails draw them too.
 */
import { attrs, html, icon, notice } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { isObject } from "./checks.js";
import { plateOf } from "./logo-plate.js";
import { presetThumbnail } from "./preset-thumbs.js";
import { PRESETS, schemeColors } from "./presets.js";
import type { Preset, Scheme } from "./presets.js";
import { ROUNDNESS } from "./brand.js";
import { STUDIO, actionButton, card } from "./studio-views.js";
import { mineSection } from "./studio-mine.js";
import type { StudioState } from "./studio-views.js";
import { cssVar } from "@lanstage/ui";

const KINDS: Record<Scheme["kind"], string> = {
  dark: "Dark",
  light: "Light",
  contrast: "High contrast",
  accent: "Colour variant",
};

/** Where the draft came from, as the gallery marks it and Reset names and sends it back. */
export interface From {
  id: string;
  scheme: string;
  name: string;
}

/** The draft's preset, a platform one or the event's own (D18), while it still exists. */
export function presetOf(state: StudioState): From | undefined {
  const p = state.draft?.manifest.preset;
  if (!isObject(p)) return undefined;
  const id = String(p.id);
  const mine = state.mine.find((m) => m.id === id);
  if (mine !== undefined) return { id, scheme: "own", name: mine.name };
  const preset = PRESETS.get(id);
  const scheme = preset?.schemes.find((s) => s.id === p.scheme);
  return preset === undefined || scheme === undefined
    ? undefined
    : { id, scheme: scheme.id, name: `${preset.name} · ${scheme.name}` };
}

/** The thumbnail's radius in its own units: the preset's corners, a sixth of their size. */
function radiusOf(preset: Preset): number {
  const tokens = isObject(preset.manifest.tokens) ? preset.manifest.tokens : {};
  const sizes = isObject(tokens.sizes) ? tokens.sizes : {};
  const brand = isObject(preset.manifest.brand) ? preset.manifest.brand : {};
  const given =
    typeof sizes.radius === "string"
      ? sizes.radius
      : ROUNDNESS[(brand.roundness as keyof typeof ROUNDNESS | undefined) ?? "soft"];
  const n = parseFloat(given);
  return Number.isNaN(n) ? 3 : given.endsWith("rem") ? (n * 16) / 3 : n / 3;
}

function headingOf(preset: Preset): string {
  const tokens = isObject(preset.manifest.tokens) ? preset.manifest.tokens : {};
  const fonts = isObject(tokens.fonts) ? tokens.fonts : {};
  return typeof fonts.heading === "string" ? fonts.heading : "system-ui";
}

/** Colours as the frames take them live, before the draft has saved (D3). */
export const colorVars = (colors: Readonly<Record<string, string>>): string =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(colors).map(([token, value]) => [cssVar("color", token), value]),
    ),
  );

function schemeButton(
  state: StudioState,
  preset: Preset,
  scheme: Scheme,
  o: { chosen: boolean; allowed: boolean },
): Html {
  const thumb = presetThumbnail(schemeColors(scheme), {
    id: `lanstage-thumb-${preset.id}-${scheme.id}`,
    logoUrl: state.logoUrl,
    plate: state.draft === undefined ? undefined : plateOf(state.draft.manifest),
    headingFamily: headingOf(preset),
    radius: radiusOf(preset),
  });
  return html`<button${attrs({ type: "button", class: "lanstage-studio-scheme", "data-action": "preset", "data-preset": preset.id, "data-scheme": scheme.id, "data-vars": colorVars(schemeColors(scheme)), "aria-pressed": o.chosen ? "true" : "false", disabled: !o.allowed })}>${thumb}<span class="lanstage-studio-scheme__name">${scheme.name}${o.chosen ? icon("check") : ""}</span><span class="lanstage-small lanstage-muted">${KINDS[scheme.kind]}</span></button>`;
}

function presetSection(
  state: StudioState,
  preset: Preset,
  chosen: string | undefined,
  embedsAllowed: boolean,
): Html {
  const allowed = embedsAllowed || !preset.embeds;
  return html`<section class="lanstage-studio-preset">
    <h2 class="lanstage-studio-preset__title">
      ${preset.name}
      ${
        preset.description === undefined
          ? ""
          : html`<span class="lanstage-small lanstage-muted">${preset.description}</span>`
      }
    </h2>
    <div class="lanstage-studio-schemes">
      ${preset.schemes.map((s) =>
        schemeButton(state, preset, s, { chosen: chosen === `${preset.id}/${s.id}`, allowed }),
      )}
    </div>
  </section>`;
}

/** `embedsAllowed`: whether the session holds `theming.embeds.write`, for the presets offered. */
export function galleryView(state: StudioState, embedsAllowed: boolean): Html {
  const from = presetOf(state);
  const chosen = from === undefined ? undefined : `${from.id}/${from.scheme}`;
  const presets = [...PRESETS.values()];
  const held = presets.filter((p) => p.embeds && !embedsAllowed).map((p) => p.name);
  const missing =
    held.length === 0
      ? ""
      : html`<p class="lanstage-field__hint">
          ${held.join(" and ")} hold embeds, which your role doesn't include. If you need them, ask
          an event owner to add embeds to your role.
        </p>`;
  const start =
    state.draft === undefined
      ? card(
          "Or keep what screens show now",
          html`<p>Edit a copy of the current theme instead of a preset.</p>
            <p class="lanstage-studio-row">
              ${actionButton("Start from the current theme", { "data-action": "start" })}
            </p>`,
        )
      : html`<p class="lanstage-studio-next">
          <a class="lanstage-button lanstage-button--primary" href="${STUDIO}yours"
            >Make it yours${icon("right")}</a
          >
        </p>`;
  return html`<div class="lanstage-studio-controls" data-refresh="gallery">
    ${notice({
      kind: "info",
      title: "Pick a look, then make it yours",
      text: "One click tries a look in the preview. Your logo and its plate stay whichever you pick.",
    })}
    ${mineSection(state, chosen, embedsAllowed)}${missing}
    ${presets.map((p) => presetSection(state, p, chosen, embedsAllowed))} ${start}
  </div>`;
}

/**
 * Make it yours or Advanced without a draft (#895): Publish ends the draft, and a tab that sent the
 * organiser back to Pick a look made the published look impossible to fine-tune. The page only
 * reads, so static/studio.js starts the draft from the current theme (the published look, or with
 * nothing published the look the event shows) when the tab is opened, and the reload opens the tab
 * on it. A reload (after Publish, Discard or a refused start) starts nothing: the page says where
 * it stands, with the button.
 */
export function startView(state: StudioState): Html {
  const what = state.current > 0 ? "the published look" : "the look the event shows now";
  return html`<div class="lanstage-studio-controls">
    ${card(
      `A draft of ${what}`,
      html`<p>
          Opening this tab starts a draft of ${what}: your changes go into it, and screens keep the
          look as it is until you publish. To use a different look, pick one in Pick a look.
        </p>
        <p class="lanstage-studio-row">
          ${actionButton("Start the draft", { "data-action": "start", "data-autostart": true }, "primary")}
        </p>`,
    )}
  </div>`;
}
