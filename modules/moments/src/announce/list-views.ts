/**
 * Beside the composer (mockup 05): the live and scheduled announcements with Edit and Withdraw
 * (one tap), the ended ones folded away, the event's own templates; and the edit form, which
 * changes a live one in place (L13).
 */
import { attrs, html, undoAttrs } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import { PREFIX, formKey } from "../page-kit.js";
import type { Level } from "./store.js";
import type { Template } from "./templates.js";
import { freeVariables, own } from "./text.js";

export interface Listed {
  id: string;
  status: string;
  title: string;
  level: Level;
  /** "3:12 left", "at 20:15", "with Breakfast · 07:45". */
  when: string;
  /** A scheduled one's whole seconds before it goes out, as the page is drawn. */
  dueIn?: number | undefined;
  /** Scheduled with its run-of-show item, so its time moves with the item's. */
  withItem?: boolean;
}

/**
 * A scheduled announcement is not out yet, so its withdraw waits 10 s with Undo in the shell's
 * undo bar (#1603); one that is out goes off the screens at once, as before (Q2). The wait never
 * runs past its time (`data-undo-by`, #1650): withdrawn within it, it goes at once, so it never
 * reaches a screen or a phone. One timed by its item goes at once too (#1666): the item may start
 * or move earlier after the page was drawn, which no time fixed in the page can follow.
 */
function withdrawUndo(a: Listed): Html | string {
  if (a.status !== "scheduled" || a.withItem === true) return "";
  const by = a.dueIn === undefined ? undefined : String(Math.max(0, a.dueIn));
  return attrs({
    ...undoAttrs(`"${a.title}" withdrawn`, `#announcement-${a.id}`),
    "data-undo-by": by,
  });
}

export function listView(o: {
  listed: Listed[];
  canWrite: boolean;
  templates: Template[];
  canDeleteTemplates: boolean;
}): Html {
  const open = o.listed.filter((a) => a.status === "live" || a.status === "scheduled");
  const done = o.listed.filter((a) => a.status !== "live" && a.status !== "scheduled");
  const item = (a: Listed) =>
    html`<li class="moments-row" id="announcement-${a.id}">
      <div>
        <strong>${a.title}</strong>
        <span class="lanstage-small lanstage-muted"
          >${a.level === "info" ? "" : a.level === "urgent" ? "Urgent · " : "Important · "}${a.status}
          · ${a.when}</span
        >
      </div>
      ${
        o.canWrite && (a.status === "live" || a.status === "scheduled")
          ? html`<div class="lanstage-cluster">
              <a
                class="lanstage-button lanstage-button--ghost lanstage-button--sm"
                href="${PREFIX}announce?edit=${a.id}"
                >Edit</a
              >
              <form method="post" action="${PREFIX}announce/${a.id}/withdraw" ${withdrawUndo(a)}>
                ${formKey()}<button
                  class="lanstage-button lanstage-button--secondary lanstage-button--sm"
                  type="submit"
                >
                  Withdraw
                </button>
              </form>
            </div>`
          : ""
      }
    </li>`;
  const own = o.templates.filter((t) => !t.builtin);
  return html`<section class="lanstage-card">
      <h2 class="lanstage-card__title">Live and scheduled</h2>
      ${
        open.length === 0
          ? html`<p class="lanstage-muted lanstage-small">Nothing live or scheduled.</p>`
          : html`<ul class="moments-list">
              ${open.map(item)}
            </ul>`
      }
      ${
        done.length === 0
          ? ""
          : html`<details>
              <summary class="lanstage-small">Ended and withdrawn</summary>
              <ul class="moments-list">
                ${done.map(item)}
              </ul>
            </details>`
      }
    </section>
    ${
      own.length === 0
        ? ""
        : html`<section class="lanstage-card">
            <h2 class="lanstage-card__title">The event's templates</h2>
            <ul class="moments-list">
              ${own.map(
                (t) =>
                  html`<li class="moments-row" id="template-${t.key}">
                    <span>${t.name}</span>
                    ${o.canDeleteTemplates ? html`<form${attrs({ method: "post", action: `${PREFIX}announce/templates/${t.key}/delete`, ...undoAttrs(`"${t.name}" deleted`, `#template-${t.key}`) })}><button class="lanstage-button lanstage-button--ghost lanstage-button--sm" type="submit">Delete</button></form>` : ""}
                  </li>`,
              )}
            </ul>
          </section>`
    }`;
}

export function editView(o: {
  id: string;
  status: string;
  title: string;
  body: string;
  variables: Record<string, string>;
}): Html {
  const vars = freeVariables(o.title, o.body);
  return html`<form
    class="lanstage-form moments-form"
    method="post"
    action="${PREFIX}announce/${o.id}/edit"
  >
    ${formKey()}
    <h2 class="lanstage-card__title">Edit announcement</h2>
    <p class="lanstage-small lanstage-muted">
      ${o.status === "live" ? "It changes in place on every screen, with an Updated chip and no new sound." : "It goes out with the new text when its time comes."}
    </p>
    <div class="lanstage-field">
      <label class="lanstage-field__label" for="title">Title</label
      ><input
        class="lanstage-input"
        id="title"
        name="title"
        maxlength="200"
        required
        value="${o.title}"
      />
    </div>
    <div class="lanstage-field">
      <label class="lanstage-field__label" for="body">Body (optional)</label
      ><textarea class="lanstage-input" id="body" name="body" maxlength="400" rows="2">
${o.body}</textarea>
    </div>
    ${vars.map(
      (v) =>
        html`<div class="lanstage-field">
          <label class="lanstage-field__label" for="var_${v}">{${v}}</label
          ><input
            class="lanstage-input"
            id="var_${v}"
            name="var_${v}"
            maxlength="60"
            value="${own(o.variables, v) ?? ""}"
          />
        </div>`,
    )}
    <div class="lanstage-cluster">
      <button class="lanstage-button lanstage-button--primary" type="submit">Save</button
      ><a class="lanstage-button lanstage-button--ghost" href="${PREFIX}announce">Cancel</a>
    </div>
  </form>`;
}

/** An ended or withdrawn one, opened from an old link: what went out, and no form to change it. */
export function closedView(o: {
  status: string;
  title: string;
  body: string;
  why: string | null;
}): Html {
  // The why is stored as a sentence ("Withdrawn by the crew."); it stands for the status.
  const why =
    o.why === null
      ? o.status === "withdrawn"
        ? "This one was withdrawn."
        : "This one has ended."
      : /[.!?]$/.test(o.why)
        ? o.why
        : `${o.why}.`;
  return html`<h2 class="lanstage-card__title">Announcement</h2>
    <p class="lanstage-small lanstage-muted">${why} It can no longer be changed.</p>
    <p><strong>${o.title}</strong></p>
    ${o.body === "" ? "" : html`<p>${o.body}</p>`}
    <div class="lanstage-cluster">
      <a class="lanstage-button lanstage-button--ghost" href="${PREFIX}announce">Back</a>
    </div>`;
}
