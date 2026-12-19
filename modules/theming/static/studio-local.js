/*
 * The Studio's controls that change only the page (plan issue-185 D10, issue-784 D3): dialogs, the
 * full-size screen preview, a swatch or plate picked for a field. They call no API and never reload;
 * a value they set is saved as the person's own change would be (studio.js).
 */
"use strict";

(() => {
  const screenFigure = document.querySelector(".lanstage-studio-preview--screen");
  const fullSize = (on) => screenFigure?.classList.toggle("lanstage-studio-preview--full", on);
  const LOCAL = {
    "discard-ask": () => document.getElementById("lanstage-studio-discard")?.showModal(),
    "light-ask": () => document.getElementById("lanstage-studio-light")?.showModal(),
    "dialog-close": (el) => el.closest("dialog")?.close(),
    preview: () => fullSize(true),
    "reset-ask": () => document.getElementById("lanstage-studio-reset")?.showModal(),
    // The plate check's one click (sheet 2): that plate, saved as any choice is.
    "plate-suggest": (el) => {
      const radio = document.querySelector(
        `input[name="plate_kind"][value="${CSS.escape(el.dataset.plate)}"]`,
      );
      if (radio === null) return;
      radio.checked = true;
      radio.dispatchEvent(new Event("change", { bubbles: true }));
    },
    swatch: (el) => {
      const hex = document.querySelector(`input[name="${CSS.escape(el.dataset.swatchFor)}"]`);
      const swatch = document.querySelector(
        `input[data-hex-for="${CSS.escape(el.dataset.swatchFor)}"]`,
      );
      if (hex === null || swatch === null) return;
      hex.value = el.dataset.colour;
      swatch.value = el.dataset.colour;
      swatch.dispatchEvent(new Event("input", { bubbles: true }));
      hex.dispatchEvent(new Event("change", { bubbles: true }));
    },
    "preview-close": () => fullSize(false),
  };

  document.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (button !== null) LOCAL[button.dataset.action]?.(button);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") fullSize(false);
  });
})();
