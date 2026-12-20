/** The dialogs of a game's menu (#1266): Links and notes, Change art, Merge. */
import { attrs, html } from "@lanstage/ui";
import type { Html, Slot } from "@lanstage/ui";
import type { Game } from "../model.js";
import { playedLine } from "./crew-data.js";
import type { Row } from "./crew-data.js";
import { PREFIX } from "./crew-kit.js";
import type { Can } from "./crew-kit.js";
import { gameIcon } from "./crew-views.js";

const STORE_NAMES: Record<string, string> = {
  steam: "Steam",
  xbox: "Xbox",
  google_play: "Google Play",
  epic: "Epic",
  gog: "GOG",
  battle_net: "Battle.net",
  ubisoft: "Ubisoft",
  other: "another store",
};
const bare = (u: string): string => u.replace(/^https?:\/\//, "");
const back = `${PREFIX}crew`;
const gamePath = (id: string, tail = "") => `${PREFIX}crew/games/${encodeURIComponent(id)}${tail}`;

const chip = (text: string): Html =>
  html`<span class="lanstage-badge lanstage-badge--plain">${text}</span>`;

const labelRow = (forId: string, label: string, end: Slot): Html =>
  html`<div class="lanstage-field__labelrow">
    <label class="lanstage-field__label" for="${forId}">${label}</label>${end}
  </div>`;

function storePart(g: Game, can: Can): Html {
  const link = g.store_links[0];
  const from = link === undefined ? "" : (STORE_NAMES[link.store] ?? link.store);
  const hint = g.store_links_own
    ? "Your own link. Clear it to go back to the automatic one."
    : link === undefined
      ? "Discord's list has no store link for this game. Paste one."
      : `From Discord's list (${from}). Fix it, or paste another store.`;
  const mark = g.store_links_own ? chip("Your own") : link === undefined ? "" : chip("Automatic");
  if (!can.moderate)
    return html`<div class="lanstage-field">
      <span class="lanstage-field__label">Store link</span>
      <p>${link === undefined ? "None" : bare(link.url)} ${mark}</p>
    </div>`;
  return html`<div class="lanstage-field">
    ${labelRow("gms-store", "Store link", mark)}
    <input
      class="lanstage-input"
      id="gms-store"
      name="store_url"
      type="url"
      value="${link?.url ?? ""}"
      placeholder="https://"
    />
    <p class="lanstage-field__hint">${hint}</p>
  </div>`;
}

const WIKI_SOURCES: Record<string, string> = {
  pattern: "From the pattern",
  own: "Your own",
  main: "The wiki's main page",
};

function wikiPart(g: Game, can: Can): Html {
  const now =
    g.wiki_choice === "none"
      ? "No wiki page"
      : g.wiki === null
        ? "No wiki set"
        : WIKI_SOURCES[g.wiki.source];
  const shown = g.wiki === null ? "" : bare(g.wiki.url);
  const lan =
    g.wiki?.lan === true ? html`<p class="lanstage-field__hint">Opens on the event's LAN.</p>` : "";
  if (!can.notes)
    return html`<div class="lanstage-field">
      <span class="lanstage-field__label">Wiki link</span>
      <p>${shown || "None"} ${chip(now ?? "")}</p>
      ${lan}
    </div>`;
  const radio = (value: string, label: string) =>
    html`<label class="lanstage-chip"
      ><input${attrs({ type: "radio", name: "wiki", value, checked: g.wiki_choice === value })} />
      ${label}</label
    >`;
  return html`<fieldset class="lanstage-field gms-wikichoice">
    <legend class="lanstage-field__label">Wiki link ${chip(now ?? "")}</legend>
    <p class="gms-link">${shown || "No link"}</p>
    ${lan}
    <div class="lanstage-chips">
      ${radio("pattern", "From the pattern")}${radio("own", "Change")}${radio("none", "No wiki page")}
    </div>
    <div class="gms-own">
      <label class="lanstage-field__label" for="gms-wiki-url">Your own address</label>
      <input
        class="lanstage-input"
        id="gms-wiki-url"
        name="wiki_url"
        type="url"
        value="${g.wiki_choice === "own" ? (g.wiki?.url ?? "") : ""}"
        placeholder="https://"
      />
    </div>
    <p class="lanstage-field__hint">From the event's pattern. Change it, or set no wiki page.</p>
  </fieldset>`;
}

export function linksDialog(g: Game, note: string, can: Can): Html {
  const notes = can.notes
    ? html`<div class="lanstage-field">
        <label class="lanstage-field__label" for="gms-note">Notes</label>
        <textarea
          class="lanstage-input gms-note"
          id="gms-note"
          name="note"
          rows="8"
          maxlength="4000"
        >
${note}</textarea>
        <p class="lanstage-field__hint">
          Markdown. Shown only to signed-in members of the event, on the game's page and in
          Tournament's sessions. Never on the screens, never to guests.
        </p>
      </div>`
    : "";
  return html`<section class="lanstage-card lanstage-dialog" aria-labelledby="gms-links">
    <div class="gms-dialog__head">
      ${gameIcon(g)}
      <div>
        <h2 class="lanstage-card__title" id="gms-links">Links and notes</h2>
        <p class="lanstage-muted">${g.name}</p>
      </div>
    </div>
    <form method="post" action="${gamePath(g.id)}" class="lanstage-form">
      <input type="hidden" name="revision" value="${g.revision}" />
      ${storePart(g, can)}${wikiPart(g, can)}${notes}
      <div class="lanstage-dialog__actions">
        <a class="lanstage-button lanstage-button--ghost" href="${back}">Cancel</a>
        <button class="lanstage-button lanstage-button--primary" type="submit">Save</button>
      </div>
    </form>
  </section>`;
}

export function artDialog(g: Game): Html {
  const cover = g.art.cover;
  const now =
    cover === null
      ? html`<p class="lanstage-muted">
          No large picture yet: the screens draw the game's generated art with its icon.
        </p>`
      : html`<img
          class="gms-cover"
          src="${cover.url}"
          alt="${g.name}'s picture now"
          width="${cover.width}"
          height="${cover.height}"
        />`;
  return html`<section class="lanstage-card lanstage-dialog" aria-labelledby="gms-art">
    <div class="gms-dialog__head">
      ${gameIcon(g)}
      <div>
        <h2 class="lanstage-card__title" id="gms-art">Change art</h2>
        <p class="lanstage-muted">${g.name}</p>
      </div>
    </div>
    ${now}
    <form
      method="post"
      action="${gamePath(g.id, "/art")}"
      enctype="multipart/form-data"
      class="lanstage-form"
    >
      <div class="lanstage-field">
        <label class="lanstage-field__label" for="gms-cover">A new large picture</label>
        <input
          class="lanstage-input"
          id="gms-cover"
          name="cover"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          required
        />
        <p class="lanstage-field__hint">
          PNG, JPEG or WebP, at most 2 MB. Wide pictures look best: heroes, cards and banners use
          it.
        </p>
      </div>
      <div class="lanstage-dialog__actions">
        <a class="lanstage-button lanstage-button--ghost" href="${back}">Cancel</a>
        <button class="lanstage-button lanstage-button--primary" type="submit">Upload</button>
      </div>
    </form>
  </section>`;
}

export function mergeDialog(
  g: Game,
  q: string,
  hits: { game: Game; row: Row | undefined }[],
  into: Game | null,
): Html {
  const head = html`<h2 class="lanstage-card__title" id="gms-merge">Merge "${g.name}" into</h2>`;
  if (into !== null) {
    return html`<section class="lanstage-card lanstage-dialog" aria-labelledby="gms-merge">
      ${head}
      <p class="gms-merge__into">${gameIcon(into)} <strong>${into.name}</strong></p>
      <p>
        Its play time and followers move to ${into.name}, and players of ${g.name} count there from
        now on. This can't be undone.
      </p>
      <form method="post" action="${gamePath(g.id, "/merge")}">
        <input type="hidden" name="into" value="${into.id}" />
        <input type="hidden" name="revision" value="${g.revision}" />
        <div class="lanstage-dialog__actions">
          <a class="lanstage-button lanstage-button--ghost" href="${back}">Cancel</a>
          <button class="lanstage-button lanstage-button--danger" type="submit">Merge</button>
        </div>
      </form>
    </section>`;
  }
  const list =
    q === ""
      ? ""
      : hits.length === 0
        ? html`<p class="lanstage-muted">No other game matches "${q}".</p>`
        : html`<ul class="lanstage-list">
            ${hits.map(
              ({ game, row }) =>
                html`<li class="lanstage-list__row">
                  ${gameIcon(game)}<span class="lanstage-list__main"
                    ><span class="lanstage-list__title">${game.name}</span
                    ><span class="lanstage-list__meta"
                      >${row === undefined ? "Not played here yet" : playedLine(row)}</span
                    ></span
                  >
                  <span class="lanstage-list__end"
                    ><a
                      class="lanstage-button lanstage-button--secondary lanstage-button--sm"
                      href="${gamePath(g.id, `/merge?into=${encodeURIComponent(game.id)}`)}"
                      >Pick</a
                    ></span
                  >
                </li>`,
            )}
          </ul>`;
  return html`<section class="lanstage-card lanstage-dialog" aria-labelledby="gms-merge">
    ${head}
    <form method="get" action="${gamePath(g.id, "/merge")}" role="search">
      <label class="lanstage-field__label" for="gms-merge-q">The game it is</label>
      <div class="lanstage-inputgroup">
        <input
          class="lanstage-input"
          id="gms-merge-q"
          name="q"
          type="search"
          value="${q}"
          placeholder="Search Discord's list"
          maxlength="60"
        />
        <button class="lanstage-button lanstage-button--secondary" type="submit">Search</button>
      </div>
    </form>
    ${list}
    <div class="lanstage-dialog__actions">
      <a class="lanstage-button lanstage-button--ghost" href="${back}">Cancel</a>
    </div>
  </section>`;
}
