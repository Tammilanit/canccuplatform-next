/** Builders for the parsed tree (tree.ts) the player's default templates (templates.ts) are written in. */
import type { TreeNode } from "./tree.js";
import type { ScreenKey } from "./words.js";

type Attrs = Record<string, TreeNode[]>;

export const t = (text: string): TreeNode => ({ text });
export const f = (field: string): TreeNode => ({ field });
/** A catalog text in the screen's language (`{{say.<key>}}`, tree.ts renderTree; #1606). */
export const w = (key: ScreenKey): TreeNode => f(`say.${key}`);
export const sec = (section: string, ...children: TreeNode[]): TreeNode => ({
  section,
  inverted: false,
  children,
});
export const not = (section: string, ...children: TreeNode[]): TreeNode => ({
  section,
  inverted: true,
  children,
});
/** An element; `cls` names a `lanstage-widget__…` part, `extra` adds attributes. */
export function el(
  tag: string,
  cls: string | null,
  children: TreeNode[],
  extra: Attrs = {},
): TreeNode {
  const attrs: Attrs = cls === null ? extra : { class: [t(`lanstage-widget__${cls}`)], ...extra };
  return { element: tag, attrs, children };
}
export const title = (field: string): TreeNode => el("p", "title", [f(field)]);
export const img = (field: string, cls: string, alt: TreeNode[] = []): TreeNode =>
  el("img", cls, [], { src: [f(field)], alt });

/**
 * The theme's own art band (v8 rule 5, "No half-empty large panel"): where a large panel has no
 * game art, the band holds the theme's glows, faded into the card by a mask (stage.css). Drawn
 * only in the hero; elsewhere the look hides it.
 */
export const THEME_BAND: TreeNode = el("div", null, [], {
  class: [t("lanstage-widget__band lanstage-widget__band--theme")],
  "aria-hidden": [t("true")],
});

/**
 * A statistic's trend arrow (contracts/screen.md, Trend arrows): `up`, `down` or `flat` in the
 * class, the glyph drawn by the look (widgets.css), since a template cannot branch on a value. An
 * absent field (under 20 minutes of counts) draws no arrow.
 */
export const trend = (field: string): TreeNode =>
  sec(
    field,
    el("span", null, [], {
      class: [t("lanstage-widget__trend lanstage-widget__trend--"), f(field)],
    }),
  );
