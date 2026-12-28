/**
 * The crew's footage markup (#951; mockup 25): the queue on the desk and the crew phone (panel 3)
 * with the event's export and its hosts and limits (panels 5 and 7). The hub's "Share a moment"
 * is share-views.ts.
 */
import { askAttrs, button, field, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { FootageView, Settings, State } from "../footage.js";
import { PREFIX, form, press } from "./kit.js";
import { itemTitle } from "./share-views.js";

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

const SOURCE = { hub: "upload", discord: "#tournaments", photos: "#photos" } as const;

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
    held: Record<string, string | true> = {},
  ) => press(at, label, { variant, fields: { action, state: f.state }, held });
  // Its file goes with it, so there is nothing an Undo could keep (#1671).
  const remove = act(
    "delete",
    "Delete",
    "danger",
    askAttrs({
      title: `Delete this ${f.kind}?`,
      follows: "It leaves the queue and every screen.",
      loss:
        f.url === null
          ? "Only its link was kept. This can't be undone."
          : "Its file is deleted. This can't be undone.",
      act: `Delete the ${f.kind}`,
    }),
  );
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
  if (f.state === "rejected") return html`${act("approve", "Approve")}${remove}`;
  return html`${act(f.pinned ? "unpin" : "pin", f.pinned ? "Unpin" : "Pin")}${act("show_now", "Show now")}${
    f.kind === "clip" ? act(f.sound ? "mute" : "sound", f.sound ? "Mute" : "Allow low sound") : ""
  }${remove}`;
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
                    ${itemTitle(f)}${f.pinned ? html` <span class="lanstage-badge lanstage-badge--primary">Pinned</span>` : ""}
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
