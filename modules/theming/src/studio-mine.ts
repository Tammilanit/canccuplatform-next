/**
 * My presets in the Studio (plan issue-784 D18; pack sheet 5): Save as my look beside Export at
 * every depth, asking only for a name (the one text field the simple depths have), and the
 * gallery's Your looks, each saved preset as a thumbnail that applies it as a preset does, with
 * Delete that asks first.
 * static/studio-mine.js opens the dialogs and sends the name.
 */
import { attrs, html, icon } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { plateOf } from "./logo-plate.js";
import type { MyPreset } from "./my-presets.js";
import { presetThumbnail } from "./preset-thumbs.js";
import { actionButton } from "./studio-views.js";
import type { StudioState } from "./studio-views.js";
import { colorVars } from "./studio-gallery.js";

export const saveMineButton = html`<button
  type="button"
  class="lanstage-button lanstage-button--secondary"
  data-mine-ask="lanstage-studio-mine-save"
>
  ${icon("plus")}Save as my look…
</button>`;

export const saveMineDialog = html`<dialog
  class="lanstage-studio-dialog"
  id="lanstage-studio-mine-save"
  aria-labelledby="lanstage-studio-mine-save-title"
>
  <form class="lanstage-studio-form" data-mine-save>
    <h2 id="lanstage-studio-mine-save-title" class="lanstage-card__title">Save as my look</h2>
    <p>Saved looks show under Your looks in Pick a look.</p>
    <label class="lanstage-field">
      <span class="lanstage-field__label">Name</span>
      <input class="lanstage-input" name="name" maxlength="60" required autocomplete="off" />
    </label>
    <p class="lanstage-studio-mine-error lanstage-field__error" role="alert" hidden></p>
    <div class="lanstage-studio-row lanstage-studio-dialog__actions">
      ${actionButton("Cancel", { "data-action": "dialog-close" }, "ghost")}
      <button type="submit" class="lanstage-button lanstage-button--primary">Save look</button>
    </div>
  </form>
</dialog>`;

const deleteDialog = html`<dialog
  class="lanstage-studio-dialog"
  id="lanstage-studio-mine-delete"
  aria-labelledby="lanstage-studio-mine-delete-title"
>
  <h2 id="lanstage-studio-mine-delete-title" class="lanstage-card__title">Delete this look?</h2>
  <p>
    <strong class="lanstage-studio-mine-name"></strong> goes from Your looks. A draft made from it
    keeps its look.
  </p>
  <div class="lanstage-studio-row lanstage-studio-dialog__actions">
    ${actionButton("Keep it", { "data-action": "dialog-close" })}
    ${actionButton("Delete", { "data-action": "mine-delete" }, "danger")}
  </div>
</dialog>`;

function mineButton(state: StudioState, p: MyPreset, chosen: boolean, allowed: boolean): Html {
  const thumb = presetThumbnail(p.colors, {
    id: `lanstage-thumb-mine-${p.id.slice(p.id.indexOf(":") + 1)}`,
    logoUrl: state.logoUrl,
    plate: state.draft === undefined ? undefined : plateOf(state.draft.manifest),
    headingFamily: "system-ui",
    radius: 3,
  });
  // prettier-ignore
  return html`<div class="lanstage-studio-mine">
    <button${attrs({ type: "button", class: "lanstage-studio-scheme", "data-action": "preset", "data-preset": p.id, "data-vars": colorVars(p.colors), "aria-pressed": chosen ? "true" : "false", disabled: !allowed })}>${thumb}<span class="lanstage-studio-scheme__name">${p.name}${chosen ? icon("check") : ""}</span></button>
    <button${attrs({ type: "button", class: "lanstage-studio-danger-link lanstage-small", "data-mine-ask": "lanstage-studio-mine-delete", "data-id": p.id, "data-name": p.name, "aria-label": `Delete ${p.name}` })}>Delete</button>
  </div>`;
}

/** Your looks: the event's saved presets first in the gallery, or how to make one. */
export function mineSection(
  state: StudioState,
  chosen: string | undefined,
  embedsAllowed: boolean,
): Html {
  const body =
    state.mine.length === 0
      ? html`<p class="lanstage-field__hint">
          ${
            state.draft === undefined
              ? html`Pick a look below and make it yours, then save it with Save as my look.`
              : html`Save this draft with <strong>Save as my look…</strong> at the top of the page
                  to use it again later.`
          }
        </p>`
      : html`<div class="lanstage-studio-schemes">
          ${state.mine.map((p) =>
            mineButton(state, p, chosen === `${p.id}/own`, embedsAllowed || !p.embeds),
          )}
        </div>`;
  return html`<section class="lanstage-studio-preset" id="lanstage-studio-mine">
    <h2 class="lanstage-studio-preset__title">
      Your looks
      <span class="lanstage-small lanstage-muted">Saved from this event's drafts.</span>
    </h2>
    ${body}${deleteDialog}
  </section>`;
}
