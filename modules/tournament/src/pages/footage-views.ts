/**
 * The footage pages' markup (#951; mockup 25): "Share a moment" with the sender's own items and
 * where each stands (panels 1, 2 and 4), and the crew's queue on the desk and the crew phone
 * (panel 3) with the event's export and its hosts and limits (panels 5 and 7). Plain forms
 * throughout: a file input takes a dropped file on a PC as it is.
 */
import { button, emptyState, field, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { FootageView, Settings, State } from "../footage.js";
import { PREFIX, form, formKey, press } from "./kit.js";

export interface SessionPick {
  id: string;
  name: string;
  starts_at: string;
}

const hhmm = (iso: string, zone: string) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(
    new Date(iso),
  );

const mb = (bytes: number) =>
  bytes >= 1e9
    ? `${(bytes / 1e9).toFixed(1)} GB`
    : bytes >= 1e6
      ? `${String(Math.round(bytes / 1e6))} MB`
      : `${String(Math.max(1, Math.round(bytes / 1e3)))} KB`;

const KIND_ICON = { photo: "▣", clip: "▶", link: "↗" } as const;
const SOURCE = { hub: "upload", discord: "#tournaments", photos: "#photos" } as const;

/** Where an item stands, in the sender's words (panel 4). */
function standing(f: FootageView): Html {
  if (f.state === "approved")
    return html`<span class="lanstage-badge lanstage-badge--ok"
      >Approved: it can show on the screen</span
    >`;
  if (f.state === "rejected")
    return html`<span class="lanstage-badge lanstage-badge--down"
      >Rejected${f.reason === null ? "" : `: ${f.reason}`}</span
    >`;
  return html`<span class="lanstage-badge lanstage-badge--late">Waiting for the crew</span>`;
}

function title(f: FootageView): string {
  if (f.kind === "link") return f.link ?? "link";
  return `${f.kind === "clip" ? "Clip" : "Photo"}${f.link === null ? "" : " from a link"}`;
}

/** The ask at Start scoring, on My sessions: one line per session being scored, and its link. */
export function footageAsk(sessions: { id: string; name: string }[]): Html {
  if (sessions.length === 0) return html``;
  return html`${sessions.map(
    (s) =>
      html`<div class="lanstage-notice lanstage-notice--ok trn-footage-ask" role="status">
        <div class="lanstage-notice__body">
          <p class="lanstage-notice__title">${s.name}: the scores are being settled</p>
          <p>Got a photo or a clip from it? Share it: the crew puts the best on the screens.</p>
        </div>
        <a class="lanstage-button lanstage-button--primary" href="${PREFIX}footage?session=${s.id}"
          >Share a moment</a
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
}): Html {
  if (o.sessions.length === 0 && o.mine.length === 0)
    return emptyState({
      icon: "flag",
      title: "No session to share from yet",
      text: "Photos and clips go with a session: once one is on, send yours here.",
    });
  const pick =
    o.sessions.length > 1
      ? html`<form method="get" action="${PREFIX}footage" class="trn-footage__pick" data-autosubmit>
          ${field({
            name: "session",
            label: "Session",
            value: o.chosen?.id ?? "",
            options: o.sessions.map((s) => ({
              value: s.id,
              label: `${s.name} · ${hhmm(s.starts_at, o.zone)}`,
            })),
          })}
          <button class="lanstage-button lanstage-button--secondary" type="submit" data-js-hide>
            Show its players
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
          <h2 class="lanstage-card__title">Add a clip or photo</h2>
          <label class="trn-drop-zone">
            <input
              class="trn-drop-zone__file"
              type="file"
              name="file"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
            />
            <span class="trn-drop-zone__title">Choose a file or take a photo</span>
            <span class="trn-drop-zone__hint"
              >On a PC, drop the clip here. Video up to ${String(o.settings.clip_mb)} MB · photo up
              to ${String(o.settings.photo_mb)} MB</span
            >
          </label>
          <p class="trn-footage__or">or</p>
          <div class="lanstage-field">
            <label class="lanstage-field__label" for="trn-footage-link">Paste a link</label>
            <input
              class="lanstage-input"
              id="trn-footage-link"
              type="url"
              name="link"
              inputmode="url"
              placeholder="https://cdn.steamusercontent.com/ugc/…"
              aria-describedby="trn-footage-link-hint"
            />
            <p class="lanstage-field__hint" id="trn-footage-link-hint">
              YouTube, Twitch, Medal or Steam link. We try to save a copy when you send it; if we
              cannot (Steam links expire), we ask you for the file.
            </p>
          </div>
          <p class="trn-footage__session">
            Session: <b>${o.chosen.name}</b> · ${hhmm(o.chosen.starts_at, o.zone)}
          </p>
          ${
            o.players.length === 0
              ? ""
              : html`<fieldset class="lanstage-fieldset trn-footage__tags">
                  <legend class="lanstage-field__label">Tag people (optional)</legend>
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
          <p class="trn-hint">The crew checks it first. Only then it shows.</p>
          ${button({ label: "Send to the crew" })}
        </form>`;
  return html`${pick}${send}
    <section class="lanstage-card">
      <h2 class="lanstage-card__title">Your clips and photos</h2>
      ${
        o.mine.length === 0
          ? html`<p class="trn-hint">What you send shows here, with where it stands.</p>`
          : html`<ul class="lanstage-list trn-footage__mine">
                ${o.mine.map(
                  (f) =>
                    html`<li class="lanstage-list__row">
                      <span class="lanstage-list__icon" aria-hidden="true"
                        >${KIND_ICON[f.kind]}</span
                      >
                      <div class="lanstage-list__main">
                        <p class="lanstage-list__title">${title(f)}</p>
                        <p class="lanstage-list__meta">
                          ${f.session?.name ?? "No session"}${f.tagged.length === 0 ? "" : ` · tags: ${f.tagged.map((t) => t.name).join(", ")}`}
                        </p>
                        ${f.copy === "failed" ? html`<p class="lanstage-list__meta">We could not save a copy of the link: please send the file too.</p>` : ""}
                        <p class="trn-footage__standing">${standing(f)}</p>
                      </div>
                    </li>`,
                )}
              </ul>
              <p class="trn-hint">Either way the crew keeps it for the LAN video.</p>`
      }
    </section>`;
}

const STATE_TABS: [State, string][] = [
  ["pending", "To approve"],
  ["approved", "Approved"],
  ["rejected", "Rejected"],
];

function preview(f: FootageView): Html {
  if (f.url === null) return html`<span class="trn-footage__thumb" aria-hidden="true">↗</span>`;
  if (f.kind === "photo")
    return html`<img class="trn-footage__thumb" src="${f.url}" alt="" loading="lazy" />`;
  return html`<video
    class="trn-footage__thumb"
    src="${f.url}"
    controls
    muted
    preload="none"
  ></video>`;
}

function rowActions(f: FootageView): Html {
  const at = `crew/footage/${f.id}`;
  const act = (
    action: string,
    label: string,
    variant: "primary" | "secondary" | "danger" = "secondary",
  ) => press(at, label, { variant, fields: { action, state: f.state } });
  const reject = form(
    at,
    html`<input type="hidden" name="action" value="reject" /><input
        type="hidden"
        name="state"
        value="${f.state}"
      /><input
        class="lanstage-input"
        name="reason"
        maxlength="200"
        placeholder="Reason (optional)"
        aria-label="Why it is rejected"
      />${button({ label: "Reject", variant: "secondary" })}`,
    "trn-footage__reject",
  );
  if (f.state === "pending") return html`${act("approve", "Approve", "primary")}${reject}`;
  if (f.state === "rejected")
    return html`${act("approve", "Approve")}${act("delete", "Delete", "danger")}`;
  return html`${act(f.pinned ? "unpin" : "pin", f.pinned ? "Unpin" : "Pin")}${act("show_now", "Show now")}${
    f.kind === "clip" ? act(f.sound ? "mute" : "sound", f.sound ? "Mute" : "Allow low sound") : ""
  }${act("delete", "Delete", "danger")}`;
}

/** The crew's queue (panel 3): one state's items with their actions. */
export function queueView(o: {
  state: State;
  footage: FootageView[];
  counts: Record<State, number>;
  zone: string;
}): Html {
  const tabs = html`<nav class="lanstage-chips trn-footage__states" aria-label="Footage">
    ${STATE_TABS.map(
      ([s, label]) =>
        html`<a
          class="lanstage-chip"
          ${s === o.state ? html` aria-current="page"` : ""}
          href="${PREFIX}crew/footage?state=${s}"
          >${label} · ${String(o.counts[s])}</a
        >`,
    )}
  </nav>`;
  const rows =
    o.footage.length === 0
      ? html`<p class="trn-hint">${o.state === "pending" ? "Nothing to approve." : "None yet."}</p>`
      : html`<ul class="trn-footage__queue">
          ${o.footage.map(
            (f) =>
              html`<li class="trn-footage__item">
                ${preview(f)}
                <div class="trn-footage__about">
                  <p class="trn-footage__name">
                    ${title(f)}${f.pinned ? html` <span class="lanstage-badge lanstage-badge--primary">Pinned</span>` : ""}
                  </p>
                  <p class="trn-footage__meta">
                    ${f.session?.name ?? "No session"} ·
                    ${f.sender.name}${f.tagged.length === 0 ? "" : `, tags: ${f.tagged.map((t) => t.name).join(", ")}`}${f.bytes > 0 ? ` · ${mb(f.bytes)}` : ""}
                    ·
                    ${SOURCE[f.source]}${f.link === null ? "" : f.copy === "saved" ? " · copy saved" : f.copy === "failed" ? " · no copy: the file was asked for" : ""}
                    · ${hhmm(f.created_at, o.zone)}
                  </p>
                  ${f.codec === "warn" ? html`<p class="trn-footage__warn">The screens skip this clip: its format could not be converted.</p>` : ""}
                  ${f.codec === "pending" ? html`<p class="trn-footage__meta">Getting it ready for the screens…</p>` : ""}
                  ${f.link !== null ? html`<p class="trn-footage__meta"><a href="${f.link}" rel="noopener noreferrer" target="_blank">${f.link}</a></p>` : ""}
                </div>
                <div class="trn-footage__actions">${rowActions(f)}</div>
              </li>`,
          )}
        </ul>`;
  return html`<section class="lanstage-card">
    ${tabs}${rows}
    <p class="trn-hint">
      Approved: it goes to the screens while a session is scored, at most a few times an hour, muted
      unless you allow low sound. Rejected: the sender sees your reason and nothing is shown. Only
      Delete removes a file.
    </p>
  </section>`;
}

/** The organiser's part (panels 5 and 7): the export and the footage settings. */
export function organiserView(o: {
  settings: Settings;
  size: { files: number; bytes: number; links: number };
}): Html {
  return html`<section class="lanstage-card">
      <h2 class="lanstage-card__title">Export footage</h2>
      <p class="trn-hint">
        Every clip and photo, shown or not, and links.csv with each item's session, game, who and
        time: ${String(o.size.files)} files + links.csv (${String(o.size.links)} links) ·
        ${mb(o.size.bytes)}.
      </p>
      <a
        class="lanstage-button lanstage-button--secondary"
        href="/api/tournament/footage/export"
        download
        >Export footage</a
      >
    </section>
    <section class="lanstage-card">
      <h2 class="lanstage-card__title">Links and limits</h2>
      ${form(
        "crew/footage/settings",
        html`<div class="lanstage-field">
            <label class="lanstage-field__label" for="trn-footage-hosts"
              >Hosts the event accepts links from</label
            >
            <textarea class="lanstage-input" id="trn-footage-hosts" name="hosts" rows="6">
${o.settings.hosts.join("\n")}</textarea>
            <p class="lanstage-field__hint">
              One per line. The platform copies only from these hosts.
            </p>
          </div>
          ${field({ name: "clip_mb", label: "A clip at most (MB)", type: "number", value: o.settings.clip_mb })}
          ${field({ name: "photo_mb", label: "A photo at most (MB)", type: "number", value: o.settings.photo_mb })}
          ${field({ name: "shows_per_hour", label: "Each item on the screens at most, times an hour", type: "number", value: o.settings.shows_per_hour })}
          ${button({ label: "Save", variant: "secondary" })}`,
      )}
    </section>`;
}
