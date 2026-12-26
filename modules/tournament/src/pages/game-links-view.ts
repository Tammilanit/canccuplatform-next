/**
 * A session's game links and the crew's notes (#1267, Q5): the catalogue entry's store link, its
 * wiki link and its note, read through the games API as the person may (members only), never
 * stored here. Nothing for a game the catalogue lacks or while games does not answer.
 */
import { html, noteHtml } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { GameLinks } from "../games.js";
import { english } from "./messages.js";
import type { Translate } from "./messages.js";

const out = (href: string, label: string): Html =>
  html`<a href="${href}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;

export function gameLinksView(
  l: GameLinks | undefined | null,
  t: Translate = english,
): Html | string {
  if (l === undefined || l === null) return "";
  const links = [
    l.store === null ? null : out(l.store.url, t("links.store")),
    l.wiki === null
      ? null
      : out(l.wiki.url, t(l.wiki.source === "main" ? "links.our_wiki" : "links.wiki")),
  ].filter((x) => x !== null);
  if (links.length === 0 && l.note === null) return "";
  return html`<div class="trn-game-links">
    ${
      links.length === 0
        ? ""
        : html`<p class="trn-game-links__row">
            ${links.map((a, i) => html`${i > 0 ? " · " : ""}${a}`)}${
              l.wiki?.lan === true ? html` <small>${t("links.lan")}</small>` : ""
            }
          </p>`
    }
    ${
      l.note === null
        ? ""
        : html`<details class="trn-game-notes">
            <summary>${t("links.notes")}</summary>
            <div class="trn-game-notes__body">${noteHtml(l.note)}</div>
          </details>`
    }
  </div>`;
}
