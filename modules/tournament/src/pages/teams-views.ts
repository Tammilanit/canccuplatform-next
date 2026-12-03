/**
 * The team maker (design section 8, mockup plan-team-maker): random or balanced from earlier
 * results in this game (someone new counts as average), keep-apart pairs held, swaps, pins and the
 * leftovers placed by hand. The balance is only a suggestion; everything goes to matches.
 */
import { attrs, button, field, html } from "@canccu/ui";
import type { Html } from "@canccu/ui";
import type { RunView } from "../types.js";
import { form, press } from "./kit.js";

export interface TeamMaker {
  strengths: Record<string, number>;
  known: string[];
  team_strengths: Record<string, number>;
  suggested_apart: [string, string][];
}

export function teamMaker(base: string, run: RunView, extra: TeamMaker | null): Html {
  const name = (id: string) => run.entrants.find((e) => e.id === id)?.name ?? "?";
  const choices = run.entrants.map((e) => ({ value: e.id, label: e.name }));
  const teamChoices = [
    { value: "", label: "Leftovers" },
    ...run.teams.map((t) => ({ value: t.id, label: t.name })),
  ];
  const strengths = Object.values(extra?.team_strengths ?? {});
  const spread = strengths.length > 1 ? Math.max(...strengths) - Math.min(...strengths) : null;
  const member = (id: string, pinned: boolean, team: string) => {
    const known = extra?.known.includes(id) === true;
    return html`<li class="trn-member">
      <span class="trn-member__name"
        >${name(id)}${pinned ? html` <span class="trn-tag">pinned here</span>` : ""}<span
          class="trn-member__why"
          >${known ? "earlier results" : "new: counts as average"} ·
          ${String(extra?.strengths[id] ?? "–")}</span
        ></span
      >
      <span class="canccu-cluster">
        ${press(base, pinned ? "Unpin" : "Pin", { fields: { op: "pin", entrant: id, pinned: pinned ? "false" : "true" } })}
        ${form(
          base,
          html`<input type="hidden" name="op" value="place" /><input
              type="hidden"
              name="entrant"
              value="${id}"
            /><select class="canccu-input" name="team" aria-label="Move ${name(id)} to">
              ${teamChoices.map((t) => html`<option${attrs({ value: t.value, selected: t.value === team })}>${t.label}</option>`)}</select
            >${button({ label: "Move", variant: "secondary" })}`,
          "trn-inline",
        )}
      </span>
    </li>`;
  };
  const teams = run.teams.map(
    (t) =>
      html`<article class="canccu-card trn-team">
        <h3 class="trn-team__title">
          ${t.name}<span class="trn-team__strength"
            >strength ${String(extra?.team_strengths[t.id] ?? "–")}</span
          >
        </h3>
        <ul class="trn-members">
          ${t.members.map((m) => member(m.entrant_id, m.pinned, t.id))}
        </ul>
      </article>`,
  );
  const how = html`<div class="canccu-cluster trn-how">
      ${press(base, run.teams.length === 0 ? "Random" : "Re-roll at random", { fields: { op: "build", how: "random" } })}
      ${press(base, run.teams.length === 0 ? "Balanced" : "Re-roll balanced", { variant: "primary", fields: { op: "build", how: "balanced" } })}
    </div>
    <p class="trn-hint">
      ${spread === null ? "Strength is each player's earlier results in this game; someone new counts as average. Only a suggestion: change anything until Lock." : `Balanced: the teams' strength differs by ${String(spread)} at most. Only a suggestion: change anything until Lock.`}
    </p>`;
  const pairs = html`<div class="canccu-card trn-apart">
    <h2 class="canccu-card__title">Keep apart</h2>
    <p class="trn-hint">For this session. Never in one team while a split exists.</p>
    <ul class="trn-people">
      ${run.keep_apart.map(
        ([a, b]) =>
          html`<li class="trn-person">
            <span>${name(a)} × ${name(b)}</span
            >${press(base, "Remove", { fields: { op: "unapart", a, b } })}
          </li>`,
      )}${(extra?.suggested_apart ?? [])
        .filter(
          ([a, b]) =>
            !run.keep_apart.some(([x, y]) => (x === a && y === b) || (x === b && y === a)),
        )
        .map(
          ([a, b]) =>
            html`<li class="trn-person">
              <span
                >${name(a)} × ${name(b)}
                <span class="trn-tag">last time in this game · suggested</span></span
              >${press(base, "Apply", { fields: { op: "apart", a, b } })}
            </li>`,
        )}
    </ul>
    ${form(
      base,
      html`<input type="hidden" name="op" value="apart" />
        <div class="canccu-cluster">
          ${field({ name: "a", label: "Keep", options: choices })}${field({ name: "b", label: "apart from", options: choices, value: choices[1]?.value ?? "" })}
        </div>
        ${button({ label: "Add a pair", variant: "secondary" })}`,
    )}
  </div>`;
  const swap =
    run.teams.length < 2
      ? ""
      : html`<div class="canccu-card">
          <h2 class="canccu-card__title">Swap two players</h2>
          ${form(
            base,
            html`<input type="hidden" name="op" value="swap" />
              <div class="canccu-cluster">
                ${field({ name: "swap_a", label: "Swap", options: choices })}${field({ name: "swap_b", label: "with", options: choices, value: choices[1]?.value ?? "" })}
              </div>
              ${button({ label: "Swap", variant: "secondary" })}`,
          )}
        </div>`;
  const left =
    run.leftovers.length === 0
      ? ""
      : html`<div class="canccu-card">
          <h2 class="canccu-card__title">Leftovers: ${String(run.leftovers.length)}</h2>
          <ul class="trn-members">
            ${run.leftovers.map((id) => member(id, false, ""))}
          </ul>
          <p class="trn-hint">Place them, keep them as substitutes, or change the team size.</p>
        </div>`;
  return html`${how}
    <div class="canccu-grid trn-teams">${teams}</div>
    <section class="canccu-band">${left}${swap}${pairs}</section>`;
}
