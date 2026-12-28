/**
 * The timeline's side actions (design section 5, Knobs; mockup plan-timeline), grouped as chips:
 * Session, People, Teams, During play, Scoring. A group shows only while it makes sense, so after
 * Lock only Cancel, Delay and Restart are left. The chips are radio buttons, so the groups work
 * without a script; on a phone the whole panel folds behind "Side actions".
 */
import { button, field, html, icon, undoAttrs } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { Loaded } from "../store.js";
import type { RunRequest, RunView } from "../types.js";
import { form, press } from "./kit.js";
import { resultForm } from "./timeline-views.js";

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

/**
 * A group's actions as chips (mockup plan-timeline): a chip opens its small form under the row, and
 * none is open at first. Radios and CSS, so it works without a script.
 */
function actions(group: string, items: [id: string, label: string, body: Html][]): Html {
  return html`<div class="trn-acts">
    ${items.map(([id, label]) => html`<input type="radio" name="trn-act-${group}" id="trn-act-${group}-${id}" class="trn-act__radio" data-act="${id}" /><label for="trn-act-${group}-${id}" class="trn-chipbtn trn-act__chip">${label}</label>`)}
    ${items.map(([id, , body]) => html`<div class="trn-act__panel" data-actpanel="${id}">${body}</div>`)}
  </div>`;
}

/** The place and lobby as pickers: the places this tournament already used, the rooms made. */
function placeForm(base: string, l: Loaded, run: RunView, places: string[]): Html {
  const s = l.s;
  const known = [...new Set([...(s.place === null ? [] : [s.place]), ...places])];
  return html`${form(
    `${base}/place`,
    html`${field({ name: "where", label: "Place", value: s.place ?? "", options: [{ value: "", label: "No place set" }, ...known.map((p) => ({ value: p, label: p }))] })}
    ${
      run.rooms.length === 0
        ? s.lobby_id === null
          ? ""
          : html`<input type="hidden" name="lobby_id" value="${s.lobby_id}" />`
        : field({
            name: "lobby_id",
            label: "Lobby",
            value: s.lobby_id ?? "",
            options: [
              { value: "", label: "The tournament's lobby" },
              ...run.rooms.map((r) => ({ value: r.channel_id, label: r.name })),
            ],
          })
    }
    ${button({ label: "Save the place", variant: "secondary" })}`,
  )}`;
}

function sessionKnobs(
  base: string,
  l: Loaded,
  run: RunView,
  locked: boolean,
  places: string[],
): Html {
  const s = l.s;
  const items: [string, string, Html][] = [
    [
      "delay",
      "Delay",
      form(
        `${base}/delay`,
        html`<div class="lanstage-cluster">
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
      ),
    ],
  ];
  if (!locked && s.status !== "registration_open")
    items.push([
      "reopen",
      "Reopen sign-up",
      form(
        `${base}/reopen`,
        html`${field({ name: "minutes", label: "For how many minutes", type: "number", value: 15 })}${button({ label: "Reopen sign-up", variant: "secondary" })}`,
      ),
    ]);
  if (!locked) items.push(["place", "Change the place", placeForm(base, l, run, places)]);
  if (!locked)
    items.push([
      "mode",
      "Change mode",
      html`<p class="trn-hint">The mode, format and times are on the set-up page.</p>
        <a class="lanstage-button lanstage-button--secondary" href="/tournament/${base}/edit"
          >Open the set-up</a
        >`,
    ]);
  items.push([
    "cancel",
    "Cancel",
    form(
      `${base}/cancel`,
      html`${field({ name: "reason", label: "Reason (the players are told)" })}${button({ label: "Cancel the session", variant: "danger" })}`,
    ),
  ]);
  return actions("session", items);
}

function people(
  base: string,
  l: Loaded,
  run: RunView,
  joins: JoinRequest[],
  rosters: Roster[],
): Html {
  const entrant = (user: string) => run.entrants.find((e) => e.user_id === user)?.id;
  // The urgent message is Announce's: it can go again once the teams were announced.
  const announced = run.steps.some((x) => x.step === "announce" && x.state === "done");
  const rows = l.registrations.map((r) => {
    const id = entrant(r.user_id);
    return html`<li class="trn-person">
      <span
        >${r.name}${r.state === "cant_make_it" ? html` <span class="lanstage-badge lanstage-badge--degraded">can't make it</span>` : ""}${r.added_by === "crew" ? html` <span class="trn-tag">added by the crew</span>` : ""}</span
      >
      <span class="lanstage-cluster"
        >${announced && id !== undefined ? press(base, "Message again", { fields: { op: "message", entrant: id } }) : ""}${press(`${base}/players/${encodeURIComponent(r.user_id)}/remove`, "Remove", { held: undoAttrs(`${r.name} removed`) })}</span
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
                    ><span class="lanstage-cluster"
                      >${press(`${base}/join/${j.id}`, "Add", { variant: "primary", fields: { decision: "accept" } })}${press(`${base}/join/${j.id}`, "No", { fields: { decision: "decline" } })}</span
                    >
                  </li>`,
              )}
            </ul>`
    }
    ${actions("people", [
      [
        "add",
        "Add a player",
        form(
          `${base}/players`,
          html`${field({ name: "user_id", label: "Their user id" })}${field({ name: "name", label: "Name" })}${button({ label: "Add", variant: "secondary" })}`,
        ),
      ],
      ["roster", "Mark the roster by hand", manualRoster(base, run, rosters)],
    ])}`;
}

/** The roster by hand (E3): who is in the room, and anyone there who did not sign up. */
function manualRoster(base: string, run: RunView, rosters: Roster[]): Html {
  const last = rosters.at(-1);
  const possible = last?.rows.filter((r) => r.status === "possible") ?? [];
  return html`${form(
    base,
    html`<input type="hidden" name="op" value="roster" /><input
        type="hidden"
        name="kind"
        value="${run.state === "setup" ? "lobby" : "lock"}"
      />
      <fieldset class="lanstage-field">
        <legend class="lanstage-field__label">Who is in the room</legend>
        ${run.entrants.map(
          (e) =>
            html`<label class="trn-check"
              ><input type="checkbox" name="present" value="${e.id}" /> ${e.name}</label
            >`,
        )}
      </fieldset>
      ${field({ name: "possible", label: "In the room, not signed up (a name)" })}
      ${button({ label: "Save the roster", variant: "secondary" })}`,
  )}${possible.length === 0 ? "" : html`<p class="trn-hint">Possible: in the lobby, not signed up: ${possible.map((r) => r.person.name).join(", ")}. They play only if you add them.</p>`}`;
}

function teams(base: string, l: Loaded): Html {
  return html`<p class="trn-hint">
      Teams of ${String(l.s.settings.team_size)}. Nothing moves until you announce.
    </p>
    <div class="lanstage-cluster">
      <a class="lanstage-button lanstage-button--secondary" href="/tournament/${base}/teams"
        >Open the team maker</a
      >${press(base, "Re-roll", { fields: { op: "build", how: "random" } })}
    </div>`;
}

function duringPlay(base: string, run: RunView): Html {
  const live = run.matches.filter((m) => m.state === "playing" || m.state === "scoring");
  return html`${
    live.length === 0
      ? html`<p class="trn-hint">No match is on.</p>`
      : html`<ul class="trn-people">
          ${live.map((m) => html`<li class="trn-person"><span>${m.label}</span>${press(base, "Restart match", { fields: { op: "restart", match: m.id } })}</li>`)}
        </ul>`
  }`;
}

/** Each match's latest answered move (a later one replaces it): whom the bot could not move. */
function unmoved(run: RunView): Html {
  const latest = new Map<string | null, RunRequest>();
  for (const q of run.requests)
    if (q.kind === "moves" && q.state === "answered") latest.set(q.match_id, q);
  const people = [...latest.values()].flatMap((q) => q.not_moved ?? []);
  if (people.length === 0) return html``;
  return html`<p class="trn-hint">In voice but not moved: move them by hand.</p>
    <ul class="trn-people">
      ${people.map(
        (p) =>
          html`<li class="trn-person">
            <span>${p.name}</span>
            <small class="trn-hint">${[p.team, p.room?.name].filter((x) => x).join(" · ")}</small>
          </li>`,
      )}
    </ul>`;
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
          ${icon("check-circle")} The bot is up · a manual move always works
        </p>`;
  return html`${status}${unmoved(run)}${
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

export function knobs(
  l: Loaded,
  run: RunView,
  o: { joins: JoinRequest[]; rosters: Roster[]; now: Date; places: string[] },
): Html {
  const base = `crew/sessions/${l.s.id}`;
  const locked = run.state !== "setup";
  const over = l.s.status === "finished" || l.s.status === "cancelled";
  const playing = locked && !over;
  const live = run.matches.filter((m) => m.state === "playing" || m.state === "scoring");
  // Each group only while it makes sense; the first one shown is open.
  const groups: [string, string, Html][] = [];
  if (!over) groups.push(["session", "Session", sessionKnobs(base, l, run, locked, o.places)]);
  if (!locked && !over)
    groups.push([
      "people",
      `People · ${String(l.registrations.length)}`,
      people(base, l, run, o.joins, o.rosters),
    ]);
  if (!locked && !over && l.s.settings.team_size > 1)
    groups.push(["teams", "Teams", teams(base, l)]);
  if (playing) groups.push(["play", "During play", duringPlay(base, run)]);
  if (playing && live.length > 0)
    groups.push(["scoring", "Scoring", html`${live.map((m) => resultForm(base, m))}`]);
  const first = groups[0]?.[0];
  return html`<section class="lanstage-card trn-side" aria-label="Side actions">
    <input type="checkbox" id="trn-side-toggle" class="trn-toggle" />
    <label for="trn-side-toggle" class="trn-sidebar"
      ><span>Side actions</span><span aria-hidden="true">▾</span></label
    >
    <div class="trn-side__body">
      <h2 class="lanstage-card__title">Side actions</h2>
      <p class="trn-hint">Each stays while it still makes sense.</p>
      ${groups.map(([id]) => html`<input type="radio" name="trn-side" id="trn-side-${id}" class="trn-side__radio" data-group="${id}" ${id === first ? html` checked` : ""} />`)}
      <div class="trn-chips" role="group" aria-label="Groups of side actions">
        ${groups.map(([id, label]) => html`<label for="trn-side-${id}" class="trn-chipbtn">${label}</label>`)}
      </div>
      ${groups.map(([id, , body]) => html`<div class="trn-side__panel" data-panel="${id}">${body}</div>`)}
      ${over ? html`<p class="trn-hint">The session is ${l.s.status === "finished" ? "over" : "cancelled"}.</p>` : ""}
      ${locked && !over ? html`<p class="trn-hint">After Lock: only Cancel, Delay or Restart.</p>` : ""}
      ${bot(base, run, o.now)}
    </div>
  </section>`;
}
