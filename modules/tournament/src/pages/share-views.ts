/**
 * The hub's "Share a moment" (#951; mockup 25, panels 1, 2 and 4) and its ask on My sessions: the
 * form, then the sender's own items and where each stands, in the visitor's words (#1604). Plain
 * forms throughout: a file input takes a dropped file on a PC as it is.
 */
import { clock } from "@lanstage/kit";
import { button, emptyState, field, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { FootageView, Settings } from "../footage.js";
import { PREFIX, formKey } from "./kit.js";
import { english } from "./messages.js";
import type { Translate } from "./messages.js";

export interface SessionPick {
  id: string;
  name: string;
  starts_at: string;
}

const KIND_ICON = { photo: "▣", clip: "▶", link: "↗" } as const;

/** Where an item stands, in the sender's words (panel 4). */
function standing(f: FootageView, t: Translate): Html {
  if (f.state === "approved")
    return html`<span class="lanstage-badge lanstage-badge--ok">${t("share.approved")}</span>`;
  if (f.state === "rejected")
    return html`<span class="lanstage-badge lanstage-badge--down"
      >${f.reason === null ? t("share.rejected") : t("share.rejected_why", { reason: f.reason })}</span
    >`;
  return html`<span class="lanstage-badge lanstage-badge--late">${t("share.waiting")}</span>`;
}

/** An item's name: its link, or what it is; the crew's queue names it in English. */
export function itemTitle(f: FootageView, t: Translate = english): string {
  if (f.kind === "link") return f.link ?? t("share.link");
  const kind = t(f.kind === "clip" ? "share.clip" : "share.photo");
  return f.link === null ? kind : t("share.from_link", { kind });
}

/** The ask at Start scoring, on My sessions: one line per session being scored, and its link. */
export function footageAsk(sessions: { id: string; name: string }[], t: Translate): Html {
  if (sessions.length === 0) return html``;
  return html`${sessions.map(
    (s) =>
      html`<div class="lanstage-notice lanstage-notice--ok trn-footage-ask" role="status">
        <div class="lanstage-notice__body">
          <p class="lanstage-notice__title">${t("share.ask_title", { name: s.name })}</p>
          <p>${t("share.ask_text")}</p>
        </div>
        <a class="lanstage-button lanstage-button--primary" href="${PREFIX}footage?session=${s.id}"
          >${t("hub.share")}</a
        >
      </div>`,
  )}`;
}

/** The hub's page: the form, then the sender's own items. */
export function shareView(o: {
  sessions: SessionPick[];
  chosen: SessionPick | undefined;
  players: { user_id: string; name: string }[];
  mine: FootageView[];
  settings: Settings;
  zone: string;
  t: Translate;
}): Html {
  const { t } = o;
  const hhmm = (iso: string) => clock(new Date(iso), o.zone, t.lang);
  if (o.sessions.length === 0 && o.mine.length === 0)
    return emptyState({
      icon: "flag",
      title: t("share.empty_title"),
      text: t("share.empty_text"),
    });
  const pick =
    o.sessions.length > 1
      ? html`<form method="get" action="${PREFIX}footage" class="trn-footage__pick" data-autosubmit>
          ${field({
            name: "session",
            label: t("share.session"),
            value: o.chosen?.id ?? "",
            options: o.sessions.map((s) => ({
              value: s.id,
              label: `${s.name} · ${hhmm(s.starts_at)}`,
            })),
          })}
          <button class="lanstage-button lanstage-button--secondary" type="submit" data-js-hide>
            ${t("share.show_players")}
          </button>
        </form>`
      : "";
  const send =
    o.chosen === undefined
      ? ""
      : html`<form
          method="post"
          action="${PREFIX}footage"
          enctype="multipart/form-data"
          class="lanstage-card trn-footage__form"
        >
          ${formKey()}<input type="hidden" name="session_id" value="${o.chosen.id}" />
          <h2 class="lanstage-card__title">${t("share.add")}</h2>
          <label class="trn-drop-zone">
            <input
              class="trn-drop-zone__file"
              type="file"
              name="file"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
            />
            <span class="trn-drop-zone__title">${t("share.choose")}</span>
            <span class="trn-drop-zone__hint"
              >${t("share.drop", { clip: o.settings.clip_mb, photo: o.settings.photo_mb })}</span
            >
          </label>
          <p class="trn-footage__or">${t("share.or")}</p>
          <div class="lanstage-field">
            <label class="lanstage-field__label" for="trn-footage-link">${t("share.paste")}</label>
            <input
              class="lanstage-input"
              id="trn-footage-link"
              type="url"
              name="link"
              inputmode="url"
              placeholder="https://cdn.steamusercontent.com/ugc/…"
              aria-describedby="trn-footage-link-hint"
            />
            <p class="lanstage-field__hint" id="trn-footage-link-hint">${t("share.link_hint")}</p>
          </div>
          <p class="trn-footage__session">
            ${t("share.session")}: <b>${o.chosen.name}</b> · ${hhmm(o.chosen.starts_at)}
          </p>
          ${
            o.players.length === 0
              ? ""
              : html`<fieldset class="lanstage-fieldset trn-footage__tags">
                  <legend class="lanstage-field__label">${t("share.tag")}</legend>
                  <div class="lanstage-chips">
                    ${o.players.map(
                      (p) =>
                        html`<label class="lanstage-chip"
                          ><input type="checkbox" name="tagged" value="${p.user_id}" />
                          ${p.name}</label
                        >`,
                    )}
                  </div>
                </fieldset>`
          }
          <p class="trn-hint">${t("share.check")}</p>
          ${button({ label: t("share.send") })}
        </form>`;
  return html`${pick}${send}
    <section class="lanstage-card">
      <h2 class="lanstage-card__title">${t("share.mine")}</h2>
      ${
        o.mine.length === 0
          ? html`<p class="trn-hint">${t("share.mine_empty")}</p>`
          : html`<ul class="lanstage-list trn-footage__mine">
                ${o.mine.map(
                  (f) =>
                    html`<li class="lanstage-list__row">
                      <span class="lanstage-list__icon" aria-hidden="true"
                        >${KIND_ICON[f.kind]}</span
                      >
                      <div class="lanstage-list__main">
                        <p class="lanstage-list__title">${itemTitle(f, t)}</p>
                        <p class="lanstage-list__meta">
                          ${f.session?.name ?? t("share.no_session")}${f.tagged.length === 0 ? "" : ` · ${t("share.tags", { names: f.tagged.map((x) => x.name).join(", ") })}`}
                        </p>
                        ${f.copy === "failed" ? html`<p class="lanstage-list__meta">${t("share.no_copy")}</p>` : ""}
                        <p class="trn-footage__standing">${standing(f, t)}</p>
                      </div>
                    </li>`,
                )}
              </ul>
              <p class="trn-hint">${t("share.kept")}</p>`
      }
    </section>`;
}
