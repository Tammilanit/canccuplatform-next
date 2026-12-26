/**
 * The `test_pattern` command (#783; contracts/screen.md, Commands): the whole page covered by a
 * pattern the crew reads from across the room. The border and corner marks show whether the
 * browser crops the edges (overscan, a kiosk not in full screen), the circle whether the picture is
 * stretched, and the name and size which screen this is and how big its page is (portrait shows).
 * Built with textContent only, like the frames; its words in the screen's language (#1606).
 */
import { el } from "./frames.js";
import { say } from "./words.js";

export function testPattern(device: string, width: number, height: number): HTMLElement {
  const pattern = el("div", "lanstage-test-pattern");
  pattern.setAttribute("role", "status");
  for (const corner of ["tl", "tr", "bl", "br"]) {
    pattern.append(
      el("span", `lanstage-test-pattern__corner lanstage-test-pattern__corner--${corner}`),
    );
  }
  const bars = el("div", "lanstage-test-pattern__bars");
  for (let i = 0; i < 6; i++) bars.append(el("span", "lanstage-test-pattern__bar"));
  const label = el("div", "lanstage-test-pattern__label");
  label.append(
    el("p", "lanstage-test-pattern__kicker", say("frame.test_pattern")),
    el("p", "lanstage-test-pattern__name", device),
    el(
      "p",
      "lanstage-test-pattern__size",
      `${width}×${height}${height > width ? ` · ${say("frame.portrait")}` : ""}`,
    ),
    el("p", "lanstage-test-pattern__left", ""),
  );
  pattern.append(el("div", "lanstage-test-pattern__circle"), bars, label);
  return pattern;
}
