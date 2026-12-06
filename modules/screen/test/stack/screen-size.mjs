// A venue screen is 16:9 (#967): 1920×1080, 2560×1440 or 3840×2160, or one of them turned to
// portrait. The screen render shot in any other window (a laptop's 16:10, a phone) shows a layout
// no screen at the venue draws, so the shot scripts refuse it before a window opens.

/** True when the window has a screen's proportions, landscape or portrait. */
export const sixteenByNine = ({ width, height }) =>
  16 * Math.min(width, height) === 9 * Math.max(width, height);

/** The screen render's pages (the player, its zones, the kiosk check), not Studio's under /admin/. */
const isScreenRender = (path) =>
  new URL(path, "http://screen.invalid").pathname.startsWith("/screen/");

/** Why `path` must not be shot in `viewport`, or null: any other page, or a screen's proportions. */
export function screenSizeProblem(path, viewport) {
  if (!isScreenRender(path) || sixteenByNine(viewport)) return null;
  const { width, height } = viewport;
  return `${path} is the screen render, shot at ${width}×${height}: a screen is 16:9 (1920×1080, 2560×1440 or 3840×2160, or turned to portrait)`;
}
