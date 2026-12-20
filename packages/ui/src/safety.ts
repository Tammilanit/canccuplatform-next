/**
 * The elements that keep people safe (contracts/theming.md, Advanced mode): a device's pairing
 * code, the offline marker, the mark of a preview on a screen (contracts/screen.md) and the
 * privacy link on public pages. ui.css draws each in
 * `lanstage-base` with every declaration `!important`, which no theme layer can override. That holds
 * only for an element that is a direct child of `<body class="lanstage-page">`, after all its other
 * children, holding text only: ui.css guards the root and the page, not any other ancestor.
 */
export const SAFETY_CLASSES = [
  "lanstage-pairing-code",
  "lanstage-offline-marker",
  "lanstage-preview-mark",
  "lanstage-privacy-link",
] as const;
export type SafetyClass = (typeof SAFETY_CLASSES)[number];
