/**
 * The team maker (design section 8, mockup plan-team-maker): How (random, balanced, by hand),
 * Re-roll and Done; a banner with each team's strength; compact player rows with their strength
 * and a tag. A row moves by dragging (tournament.js) or through its menu, which is the tap and
 * keyboard path and works without a script. Keep-apart pairs and the leftovers have a panel each.
 * The balance is only a suggestion; everything goes to matches.
 */
import { button, field, html } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";
import type { RunView } from "../types.js";
import { form, press } from "./kit.js";

export interface TeamMaker {
  strengths: Record<string, number>;
  known: string[];
  team_strengths: Record<string, number>;
  suggested_apart: [string, string][];
}

export type How = "random" | "balanced" | "hand";

/** `how` is what the last build or the page's ?how= said; null when the page was just opened. */
export function teamMaker(
  base: string,
  run: RunView,
  extra: TeamMaker | null,
  how: How | null,
): Html {
  const name = (id: string) => run.entrants.find((e) => e.id === id)?.name ?? "?";
  const teamName = (id: string) => run.teams.find((t) => t.id === id)?.name ?? "?";
  const teamOf = (id: string) => run.teams.find((t) => t.members.some((m) => m.entrant_id === id));
  const choices = run.entrants.map((e) => ({ value: e.id, label: e.name }));
  const apart = new Set(run.keep_apart.flat());
  // The API gives each team's total; the sheet and the balance read the average of its members.
  const avg = (t: RunView["teams"][number]): number | null => {
    const sum = extra?.team_strengths[t.id];
    return sum === undefined || t.members.length === 0 ? null : Math.round(sum / t.members.length);
  };
  // A page just opened has no ?how=: teams that exist were built by the default, Balanced.
  const current: How | null = how ?? (run.teams.length > 0 ? "balanced" : null);
  const strengths = run.teams.map(avg).filter((v): v is number => v !== null);
  const spread = strengths.length > 1 ? Math.max(...strengths) - Math.min(...strengths) : null;
  const top = Math.max(1, ...strengths);

  // The row's menu: the tap and keyboard path to everything a drag does.
  const menu = (id: string, pinned: boolean, team: string) =>
    html`<details class="trn-menu">
      <summary aria-label="Menu for ${name(id)}">⋯</summary>
      <div class="trn-menu__body">
        ${team === "" ? "" : press(base, pinned ? "Unpin" : "Pin here", { fields: { op: "pin", entrant: id, pinned: pinned ? "false" : "true" } })}
        ${[...run.teams.filter((t) => t.id !== team).map((t) => ({ id: t.id, label: `Move to ${t.name}` })), ...(team === "" ? [] : [{ id: "", label: "Move to the leftovers" }])].map((t) => press(base, t.label, { fields: { op: "place", entrant: id, team: t.id } }))}
        ${form(
          base,
          html`<input type="hidden" name="op" value="swap" /><input
              type="hidden"
              name="swap_a"
              value="${id}"
            />
            <select class="lanstage-input" name="swap_b" aria-label="Swap ${name(id)} with">
              ${choices.filter((c) => c.value !== id).map((c) => html`<option value="${c.value}">${c.label}</option>`)}</select
            >${button({ label: "Swap", variant: "secondary" })}`,
          "trn-inline",
        )}
      </div>
    </details>`;

  const member = (id: string, pinned: boolean, team: string) => {
    const known = extra?.known.includes(id) === true;
    const tag = pinned
      ? "pinned here"
      : apart.has(id)
        ? "kept apart"
        : known
          ? "earlier results"
          : "new: counts as average";
    return html`<li class="trn-member" draggable="true" data-player="${id}">
      <span class="trn-member__grip" aria-hidden="true">⠿</span>
      <span class="trn-member__who"
        ><span class="trn-member__name">${name(id)}</span>
        <span class="trn-tag${pinned || apart.has(id) ? " trn-tag--on" : ""}">${tag}</span></span
      >
      <span class="trn-member__num">${String(extra?.strengths[id] ?? "–")}</span>
      ${menu(id, pinned, team)}
    </li>`;
  };

  const teams = run.teams.map(
    (t) =>
      html`<article class="lanstage-card trn-team" data-team="${t.id}">
        <h3 class="trn-team__title">
          ${t.name}<span class="trn-team__strength">strength ${String(avg(t) ?? "–")}</span>
        </h3>
        <ul class="trn-members">
          ${t.members.map((m) => member(m.entrant_id, m.pinned, t.id))}
        </ul>
      </article>`,
  );

  const chip = (label: string, mode: How, on: boolean) =>
    mode === "hand"
      ? html`<a
          class="trn-chipbtn${on ? " trn-chipbtn--on" : ""}"
          href="?how=hand"
          aria-current="${on ? "true" : "false"}"
          >${label}</a
        >`
      : form(
          base,
          html`<input type="hidden" name="op" value="build" /><input
              type="hidden"
              name="how"
              value="${mode}"
            /><button class="trn-chipbtn${on ? " trn-chipbtn--on" : ""}" type="submit">
              ${label}
            </button>`,
          "trn-press",
        );
  const controls = html`<div class="trn-controls">
    <span class="trn-controls__label">How</span>
    <div class="trn-chips">
      ${chip("Random", "random", current === "random")}${chip("Balanced", "balanced", current === "balanced")}${chip("By hand", "hand", current === "hand")}
    </div>
    ${press(base, "Re-roll", { fields: { op: "build", how: current === "random" ? "random" : "balanced" }, disabled: run.teams.length === 0 || current === "hand" })}
    ${run.steps.some((s) => s.step === "make_teams" && s.state === "pending") ? press(base, "Done", { variant: "primary", fields: { op: "step", step: "make_teams" } }) : html`<a class="lanstage-button lanstage-button--primary" href="/tournament/${base}">Done</a>`}
  </div>`;

  const banner =
    run.teams.length === 0
      ? html`<p class="trn-hint">
          No teams yet: choose how, and the signed-up people are split by the team size.
        </p>`
      : html`<section class="trn-balance" aria-label="Balance">
          <p class="trn-balance__title">
            ${spread === null ? "Balance" : `${current === "random" ? "Random: t" : current === "balanced" ? "Balanced: t" : "T"}he teams' strength differs by ${String(spread)} at most`}
          </p>
          <p class="trn-hint">
            From earlier results in this game; someone new counts as average. Only a suggestion:
            change anything.
          </p>
          <ul class="trn-balance__bars">
            ${run.teams.map((t) => html`<li><span>${t.name}</span><meter min="0" max="${String(top)}" value="${String(avg(t) ?? 0)}" aria-label="${t.name} strength"></meter><b>${String(avg(t) ?? "–")}</b></li>`)}
          </ul>
        </section>`;

  const pairs = [
    ...run.keep_apart.map(([a, b]) => {
      const [ta, tb] = [teamOf(a), teamOf(b)];
      return html`<li class="trn-person">
        <span
          >${name(a)} × ${name(b)}
          ${ta !== undefined && tb !== undefined && ta.id !== tb.id ? html`<small class="trn-hint">Kept apart: ${teamName(ta.id)} and ${teamName(tb.id)}</small>` : ""}</span
        >${press(base, "Remove", { fields: { op: "unapart", a, b } })}
      </li>`;
    }),
    ...(extra?.suggested_apart ?? [])
      .filter(
        ([a, b]) => !run.keep_apart.some(([x, y]) => (x === a && y === b) || (x === b && y === a)),
      )
      .map(
        ([a, b]) =>
          html`<li class="trn-person">
            <span
              >${name(a)} × ${name(b)}
              <small class="trn-hint">Last time in this game · suggested</small></span
            >${press(base, "Apply", { fields: { op: "apart", a, b } })}
          </li>`,
      ),
  ];
  const keepApart = html`<section class="lanstage-card trn-apart">
    <h2 class="lanstage-card__title">Keep apart</h2>
    <p class="trn-hint">For this session. Never in one team while a split exists.</p>
    <ul class="trn-people">
      ${pairs}
    </ul>
    <details class="trn-disclose">
      <summary>+ Add a pair</summary>
      ${form(
        base,
        html`<input type="hidden" name="op" value="apart" />
          <div class="lanstage-cluster">
            ${field({ name: "a", label: "Keep", options: choices })}${field({ name: "b", label: "apart from", options: choices, value: choices[1]?.value ?? "" })}
          </div>
          ${button({ label: "Add the pair", variant: "secondary" })}`,
      )}
    </details>
  </section>`;

  const leftovers =
    run.leftovers.length === 0
      ? ""
      : html`<section class="lanstage-card trn-left" data-team="">
          <h2 class="lanstage-card__title">Leftovers: ${String(run.leftovers.length)}</h2>
          <p class="trn-hint">
            ${String(run.entrants.length)} in the lobby, ${String(run.teams.length)} teams of
            ${String(run.teams[0]?.members.length ?? "–")}
          </p>
          <ul class="trn-members">
            ${run.leftovers.map(
              (id) =>
                html`<li class="trn-member" draggable="true" data-player="${id}">
                  <span class="trn-member__grip" aria-hidden="true">⠿</span>
                  <span class="trn-member__who"
                    ><span class="trn-member__name">${name(id)}</span>
                    <span class="trn-tag"
                      >${extra?.known.includes(id) === true ? "earlier results" : "new: counts as average"}</span
                    ></span
                  >
                  <span class="trn-member__num">${String(extra?.strengths[id] ?? "–")}</span>
                  <details class="trn-menu trn-menu--place">
                    <summary>Place in…</summary>
                    <div class="trn-menu__body">
                      ${run.teams.map((t) => press(base, t.name, { fields: { op: "place", entrant: id, team: t.id } }))}
                    </div>
                  </details>
                </li>`,
            )}
          </ul>
          <p class="trn-hint">
            Or keep them as substitutes: leave them here, they play only if someone drops out.
          </p>
        </section>`;

  const dropForm = form(
    base,
    html`<input type="hidden" name="op" value="place" /><input
        type="hidden"
        name="entrant"
        value=""
      /><input type="hidden" name="team" value="" /><input
        type="hidden"
        name="swap_a"
        value=""
      /><input type="hidden" name="swap_b" value="" />`,
    "trn-drop",
  );
  return html`${controls}${banner}
    <div class="trn-maker" data-maker>
      <div class="lanstage-grid trn-teams">${teams}</div>
      <p class="trn-hint">
        Drag a player onto another to swap them, or onto a team to move them. A pin keeps a player
        in a team through a re-roll.
      </p>
      <section class="lanstage-band">${keepApart}${leftovers}</section>
      ${dropForm}
    </div>`;
}
