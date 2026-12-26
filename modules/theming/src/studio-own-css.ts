/**
 * A theme's own CSS, read-only (#1592; the product owner's decision of 2026-12-11 in #1082): the
 * Theme studio has no CSS editor, and own CSS lives only in theme packages, reviewed like the
 * presets. A saved theme that has some keeps drawing it; the studio shows it, exports it with the
 * package and offers to remove it (`PATCH …/draft/parts` with `css: []`, then each file's
 * `DELETE …/draft/file`; static/studio-advanced.js).
 */
import type { SqlClient } from "@lanstage/kit";
import { attrs, html, icon } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { list } from "./checks.js";
import type { DraftRow } from "./drafts.js";
import type { FileStore } from "./files.js";

export const OWN_CSS_ID = "lanstage-studio-own-css";

export interface OwnCss {
  path: string;
  text: string;
}

/** A package file of the draft as text; empty when it holds none at `path`. */
export async function draftText(c: SqlClient, files: FileStore, path: string): Promise<string> {
  const { rows } = await c.query(
    `SELECT file FROM theming_package_files WHERE owner = 'draft' AND path = $1`,
    [path],
  );
  const file = (rows[0] as { file: string | null } | undefined)?.file;
  const bytes = file === undefined || file === null ? undefined : await files.read(file);
  return bytes === undefined ? "" : bytes.toString("utf8");
}

export const cssPaths = (d: DraftRow): string[] =>
  list(d.manifest.css).filter((p): p is string => typeof p === "string");

/** The draft's CSS files in theme.yaml's order, with their text. */
export async function ownCssOf(c: SqlClient, files: FileStore, d: DraftRow): Promise<OwnCss[]> {
  const out: OwnCss[] = [];
  for (const path of cssPaths(d)) out.push({ path, text: await draftText(c, files, path) });
  return out;
}

/** Nothing for a theme without CSS of its own. */
export function ownCssView(css: OwnCss[]): Html | string {
  if (css.length === 0) return "";
  // prettier-ignore
  const shown = css.map(({ path, text }) => html`<details class="lanstage-studio-own-css__file"><summary>${path}</summary><pre class="lanstage-studio-own-css__text" tabindex="0">${text}</pre></details>`);
  return html`<section class="lanstage-studio-section" ${attrs({ id: OWN_CSS_ID })}>
    <h2 class="lanstage-card__title">Your CSS</h2>
    <p class="lanstage-card__desc">
      This theme has CSS of its own, from a theme package. The screens and pages keep drawing it. It
      can't be changed here: change it in the package, then import the package again.
    </p>
    ${shown}
    <p class="lanstage-studio-row">
      <a
        class="lanstage-button lanstage-button--secondary"
        href="/api/theming/draft/package"
        download
        >${icon("download")}Export the theme package</a
      >
    </p>
    <details class="lanstage-studio-confirm">
      <summary>Remove it</summary>
      <form
        class="lanstage-studio-form"
        data-action="css-remove"
        ${attrs({ "data-paths": JSON.stringify(css.map((f) => f.path)) })}
      >
        <p>
          The theme then draws only with its colours, fonts, box looks and knobs. Its CSS stays in
          earlier revisions and in any package you exported.
        </p>
        <button class="lanstage-button lanstage-button--danger" type="submit">
          Remove the CSS
        </button>
      </form>
    </details>
  </section>`;
}
