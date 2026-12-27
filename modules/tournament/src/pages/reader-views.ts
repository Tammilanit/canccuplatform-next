/**
 * The score-screen reader on the settings page (as pizza's Integrations, mockup 20 of step 5): the
 * lead turns it on for the event and sets its daily bound; an integrations admin sets, replaces or
 * revokes the provider key, of which only the last four characters are ever shown.
 */
import type { FastifyInstance } from "fastify";
import { askAttrs, attrs, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { AppDeps } from "../http.js";
import type { ReaderStatus } from "../reader-key.js";
import { INTEGRATIONS } from "../reader-key.js";
import { back, crewCtx, form, formText, viaApi } from "./kit.js";
import type { PageCtx } from "./kit.js";

// A revoked key is gone: only the provider can give it again (#1671).
const REVOKE = askAttrs({
  title: "Revoke the key?",
  follows: "The reader stops at once; score screens are scored by hand until a new key is set.",
  loss: "The key is deleted. This can't be undone.",
  act: "Revoke the key",
});

export function readerCard(r: ReaderStatus, c: PageCtx): Html {
  const keyed = c.session.rights.has(INTEGRATIONS);
  const state = r.key.rejected
    ? "The provider refused the key: set a new one."
    : r.key.set
      ? `Key ending ${r.key.last4 ?? ""}, set by ${r.key.set_by?.name ?? "—"}`
      : "No key yet.";
  return html`<div class="lanstage-card" id="reader">
    <h2 class="lanstage-card__title">AI reader for score screens</h2>
    <p class="trn-hint">
      ${r.provider}, ${r.model}. Score screens go to this outside service, which drafts places,
      names and stats; the game master checks everything, and nothing counts until Score ready.
      Scoring by hand always works.
    </p>
    ${form(
      "crew/settings/reader",
      html`<label class="lanstage-field--check trn-check"
          ><input
            type="checkbox"
            class="lanstage-check"
            name="enabled"
            value="true"
            ${r.enabled ? html`checked` : ""}
          />
          Read score screens with the AI reader</label
        >
        <label class="trn-box"
          ><span>Reads a day, at most</span
          ><input
            class="lanstage-input"
            type="number"
            min="1"
            max="1000"
            name="daily_reads"
            value="${String(r.daily_reads)}"
            required
        /></label>
        <p class="trn-hint">
          ${String(r.reads_today)} ${r.reads_today === 1 ? "read" : "reads"} today.
          ${r.available ? "The reader is on." : "The reader is off."}
        </p>
        <button class="lanstage-button lanstage-button--primary" type="submit">Save</button>`,
    )}
    <p class="trn-sub">The provider key</p>
    <p class="trn-hint">${state}</p>
    ${
      keyed
        ? html`${form(
            "crew/settings/reader/key",
            html`<label class="lanstage-field__label" for="trn-reader-key"
                >${r.key.set ? "Replace the key" : "Set the key"}</label
              ><input
                id="trn-reader-key"
                class="lanstage-input"
                type="password"
                name="api_key"
                autocomplete="off"
                required
                minlength="8"
              />
              <button class="lanstage-button lanstage-button--secondary" type="submit">
                Save the key
              </button>`,
          )}${r.key.set ? form("crew/settings/reader/revoke", html`<button${attrs({ class: "lanstage-button lanstage-button--danger", type: "submit", ...REVOKE })}>Revoke the key</button>`) : ""}`
        : html`<p class="trn-hint">An event admin with the Integrations right sets the key.</p>`
    }
  </div>`;
}

export function readerPages(app: FastifyInstance, deps: AppDeps): void {
  app.post("/crew/settings/reader", async (request, reply) => {
    await crewCtx(deps, request);
    const a = await viaApi(app, request, "PUT", "/api/tournament/reader", {
      enabled: formText(request, "enabled") === "true",
      daily_reads: Number(formText(request, "daily_reads") ?? 100),
    });
    return back(reply, "crew/settings", a, "Saved.");
  });
  app.post("/crew/settings/reader/key", async (request, reply) => {
    await crewCtx(deps, request);
    const a = await viaApi(app, request, "PUT", "/api/tournament/reader/key", {
      api_key: formText(request, "api_key") ?? "",
    });
    return back(reply, "crew/settings", a, "The key is saved.");
  });
  app.post("/crew/settings/reader/revoke", async (request, reply) => {
    await crewCtx(deps, request);
    const a = await viaApi(app, request, "DELETE", "/api/tournament/reader/key");
    return back(reply, "crew/settings", a, "The key is revoked.");
  });
}
