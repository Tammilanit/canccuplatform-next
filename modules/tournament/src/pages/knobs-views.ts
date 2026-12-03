/**
 * The timeline's side actions (design section 5, Knobs), each while it still makes sense: the
 * session (delay, cancel, reopen, where), the people (latecomers, removals, join requests, the
 * urgent message again), the bot's answers with "Ask the bot again" and the roster by hand (E3).
 */
import { button, field, html, icon } from "@canccu/ui";
import type { Html } from "@canccu/ui";
import type { Loaded } from "../store.js";
import type { RunView } from "../types.js";
import { form, press } from "./kit.js";

export interface JoinRequest {
  id: string;
  name: string;
  state: string;
}

export interface Roster {
  kind: string;
  source: string;
  rows: {
    entrant_id: string | null;
    status: string;
    person: { user_id: string | null; name: string };
  }[];
}

const KIND: Record<string, string> = {
  rooms: "make the rooms",
  moves: "move people",
  roster: "take the roster",
  messages: "send a message",
  release: "remove the rooms",
};
/** An answer this late means the bot is not answering (E3): the manual path is shown first. */
const LATE_MS = 60_000;

function sessionKnobs(base: string, l: Loaded, locked: boolean): Html {
  const s = l.s;
  const over = s.status === "finished" || s.status === "cancelled";
  if (over)
    return html`<p class="trn-hint">
      The session is ${s.status === "finished" ? "over" : "cancelled"}.
    </p>`;
  return html`${form(
      `${base}/delay`,
      html`<div class="canccu-cluster">
          ${field({ name: "minutes", label: "Delay by (minutes)", type: "number", value: 10 })}${field(
            {
              name: "scope",
              label: "What moves",
              options: [
                { value: "session", label: "This session" },
                { value: "following", label: "This and the later ones" },
              ],
            },
          )}
        </div>
        ${button({ label: "Delay", variant: "secondary" })}`,
    )}
    ${locked || s.status === "registration_open" ? "" : press(`${base}/reopen`, "Reopen sign-up for 15 min", { fields: { minutes: "15" } })}
    ${form(
      `${base}/place`,
      html`<div class="canccu-cluster">
          ${field({ name: "where", label: "Where", value: s.place ?? "" })}${field({ name: "lobby_id", label: "Lobby id", value: s.lobby_id ?? "" })}
        </div>
        ${button({ label: "Save the place", variant: "secondary" })}`,
    )}
    <details class="trn-danger">
      <summary>Cancel the session</summary>
      ${form(
        `${base}/cancel`,
        html`${field({ name: "reason", label: "Reason (the players are told)" })}${button({ label: "Cancel the session", variant: "danger" })}`,
      )}
    </details>`;
}

function people(
  base: string,
  l: Loaded,
  run: RunView,
  locked: boolean,
  joins: JoinRequest[],
): Html {
  const entrant = (user: string) => run.entrants.find((e) => e.user_id === user)?.id;
  // The urgent message is Announce's: it can go again once the teams were announced.
  const announced = run.steps.some((x) => x.step === "announce" && x.state === "done");
  const rows = l.registrations.map((r) => {
    const id = entrant(r.user_id);
    return html`<li class="trn-person">
      <span
        >${r.name}${r.state === "cant_make_it" ? html` <span class="canccu-badge canccu-badge--degraded">can't make it</span>` : ""}${r.added_by === "crew" ? html` <span class="trn-tag">added by the crew</span>` : ""}</span
      >
      <span class="canccu-cluster"
        >${announced && id !== undefined ? press(base, "Message again", { fields: { op: "message", entrant: id } }) : ""}${locked ? "" : press(`${base}/players/${encodeURIComponent(r.user_id)}/remove`, "Remove")}</span
      >
    </li>`;
  });
  const pending = joins.filter((j) => j.state === "pending");
  return html`<ul class="trn-people">
      ${rows.length > 0 ? rows : html`<li class="trn-hint">Nobody has signed up yet.</li>`}
    </ul>
    ${
      pending.length === 0
        ? ""
        : html`<h3 class="trn-sub">Asked to join</h3>
            <ul class="trn-people">
              ${pending.map(
                (j) =>
                  html`<li class="trn-person">
                    <span>${j.name}</span
                    ><span class="canccu-cluster"
                      >${press(`${base}/join/${j.id}`, "Add", { variant: "primary", fields: { decision: "accept" } })}${press(`${base}/join/${j.id}`, "No", { fields: { decision: "decline" } })}</span
                    >
                  </li>`,
              )}
            </ul>`
    }
    ${
      locked
        ? ""
        : html`<details>
            <summary>Add a player</summary>
            ${form(`${base}/players`, html`${field({ name: "user_id", label: "Their user id" })}${field({ name: "name", label: "Name" })}${button({ label: "Add", variant: "secondary" })}`)}
          </details>`
    }`;
}

function bot(base: string, run: RunView, now: Date): Html {
  const waiting = run.requests.filter((q) => q.state === "sent");
  const late = waiting.filter((q) => now.getTime() - new Date(q.sent_at).getTime() > LATE_MS);
  const status =
    late.length > 0
      ? html`<p class="trn-bot trn-bot--down">
          ${icon("warn")} The bot has not answered. A manual move always works: tell people where to
          go, and mark the roster by hand.
        </p>`
      : html`<p class="trn-bot">
          ${icon("check-circle")} The bot answers. A manual move always works.
        </p>`;
  return html`${status}${
    waiting.length === 0
      ? ""
      : html`<ul class="trn-people">
          ${waiting.map(
            (q) =>
              html`<li class="trn-person">
                <span>Asked the bot to ${KIND[q.kind] ?? q.kind}: no answer yet</span
                >${press(base, "Ask the bot again", { fields: { op: "retry", request: q.id } })}
              </li>`,
          )}
        </ul>`
  }`;
}

/** The roster by hand (E3): who is in the room, and anyone there who did not sign up. */
function manualRoster(base: string, run: RunView, rosters: Roster[]): Html {
  const last = rosters.at(-1);
  const possible = last?.rows.filter((r) => r.status === "possible") ?? [];
  return html`<details>
    <summary>Mark the roster by hand</summary>
    ${form(
      base,
      html`<input type="hidden" name="op" value="roster" /><input
          type="hidden"
          name="kind"
          value="${run.state === "setup" ? "lobby" : "lock"}"
        />
        <fieldset class="canccu-field">
          <legend class="canccu-field__label">Who is in the room</legend>
          ${run.entrants.map(
            (e) =>
              html`<label class="trn-check"
                ><input type="checkbox" name="present" value="${e.id}" /> ${e.name}</label
              >`,
          )}
        </fieldset>
        ${field({ name: "possible", label: "In the room, not signed up (a name)" })}
        ${button({ label: "Save the roster", variant: "secondary" })}`,
    )}${possible.length === 0 ? "" : html`<p class="trn-hint">Possible: in the lobby, not signed up: ${possible.map((r) => r.person.name).join(", ")}. They play only if you add them.</p>`}
  </details>`;
}

export function knobs(
  l: Loaded,
  run: RunView,
  o: { joins: JoinRequest[]; rosters: Roster[]; now: Date },
): Html {
  const base = `crew/sessions/${l.s.id}`;
  const locked = run.state !== "setup";
  return html`<section class="canccu-band trn-knobs" aria-label="Side actions">
    <div class="canccu-card">
      <h2 class="canccu-card__title">Session</h2>
      ${sessionKnobs(base, l, locked)}
    </div>
    <div class="canccu-card">
      <h2 class="canccu-card__title">People · ${String(l.registrations.length)}</h2>
      ${people(base, l, run, locked, o.joins)}
    </div>
    <div class="canccu-card">
      <h2 class="canccu-card__title">The bot</h2>
      ${bot(base, run, o.now)}${locked && run.state !== "locked" ? "" : manualRoster(base, run, o.rosters)}
    </div>
    ${locked ? html`<p class="trn-hint">After Lock: only Cancel, Delay or Restart.</p>` : ""}
  </section>`;
}
