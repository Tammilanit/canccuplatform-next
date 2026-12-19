/**
 * The set-up form's format part (mockup plan-bracket-preview): team size as chips, a "How N split"
 * card per size, and for each size the formats that fit as cards with a Quickest or Longer tag, the
 * match count, rounds, estimated length and a mini bracket. A size with no format says why. Every
 * size's cards are in the page; CSS shows the chosen size's (the radios are before them), and each
 * size has its own `template_<size>` radios, which the form's handler reads for the chosen size.
 */
import { attrs, html, raw } from "@lanstage/ui";
import type { Html } from "@lanstage/ui";

export interface Format {
  template: { kind: string };
  matches: number;
  rounds: number;
  byes: number;
  estimated_minutes: number;
}

export interface Size {
  team_size: number;
  teams: number;
  left_over: number;
  over_limit: boolean;
  formats: Format[];
}

export interface Preview {
  players: number;
  sizes: Size[];
}

/** A tournament bracket holds this many teams (settings.ts BRACKET_LIMIT). */
const LIMIT = 8;
const KINDS: Record<string, [string, string]> = {
  single_elimination: ["Single elimination", "Losers are out after one match"],
  double_elimination: ["Double elimination", "Out after two losses"],
  heat: ["One heat", "All the teams play at once"],
  round_robin: ["Round robin", "Everyone plays everyone"],
};
const count = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;
export const hm = (m: number) =>
  m >= 60 ? `${String(Math.floor(m / 60))} h ${String(m % 60)} min` : `${String(m)} min`;

/** Radio options drawn as chips: the input is hidden, its label is the chip. */
export const segment = (
  name: string,
  options: [string, string][],
  current: string,
  id?: (value: string) => string,
): Html =>
  html`<div class="trn-seg" role="radiogroup">
    ${options.map(
      ([value, label]) =>
        html`<label class="trn-seg__opt"
          ><input${attrs({ type: "radio", name, value, checked: value === current, id: id?.(value) })} /><span
            >${label}</span
          ></label
        >`,
    )}
  </div>`;

/** A small bracket drawn from the format's own numbers: columns of matches, narrowing to the final. */
function miniBracket(kind: string, teams: number, rounds: number): Html {
  if (kind === "heat")
    return html`<svg class="trn-mini" viewBox="0 0 80 28" aria-hidden="true">
      <rect x="2" y="2" width="76" height="24" rx="4" />
      ${raw(
        Array.from(
          { length: Math.min(teams, 8) },
          (_x, i) => `<circle cx="${String(12 + i * 9)}" cy="14" r="3"/>`,
        ).join(""),
      )}
    </svg>`;
  const cols = Math.max(1, Math.min(rounds, 6));
  const boxes = (row: number, columns: number) =>
    Array.from({ length: columns }, (_x, c) => {
      const n = Math.max(1, Math.ceil(teams / 2 ** (c + 1)));
      return Array.from({ length: Math.min(n, 4) }, (_y, i) => {
        const gap = 24 / Math.min(n, 4);
        return `<rect x="${String(2 + c * 26)}" y="${String(row + i * gap + gap / 2 - 3)}" width="18" height="6" rx="1.5"/>`;
      }).join("");
    }).join("");
  const double = kind === "double_elimination";
  return html`<svg
    class="trn-mini"
    viewBox="0 0 ${String(cols * 26)} ${double ? "56" : "28"}"
    aria-hidden="true"
  >
    ${raw(boxes(0, cols))}${double ? raw(boxes(30, Math.max(1, cols - 1))) : ""}
  </svg>`;
}

/**
 * `saved` is the chosen format's kind. With none saved, a team mode still shows one card chosen,
 * the quickest: "No bracket" is the one-match mode's choice, so the radios are never all empty.
 */
function formatCards(size: Size, saved: string | null, name: string): Html {
  if (size.formats.length === 0)
    return html`<p class="trn-why">
      ${
        size.teams < 2
          ? `Needs at least 2 teams: the people signed up make ${count(size.teams, "team", "teams")}${size.team_size > 1 ? ` of ${String(size.team_size)}` : ""}.`
          : size.over_limit
            ? `A bracket holds ${String(LIMIT)} teams at most: ${String(size.teams)} are too many for a size of ${String(size.team_size)}. Pick a larger team size.`
            : `No format fits ${count(size.teams, "team", "teams")}.`
      }
    </p>`;
  const times = size.formats.map((f) => f.estimated_minutes);
  const quick = Math.min(...times);
  const long = Math.max(...times);
  const picked =
    saved !== null && size.formats.some((f) => f.template.kind === saved)
      ? saved
      : saved === null
        ? (size.formats.find((f) => f.estimated_minutes === quick)?.template.kind ?? null)
        : null;
  return html`<div class="trn-fcards">
    ${size.formats.map((f) => {
      const [title, note] = KINDS[f.template.kind] ?? [f.template.kind, ""];
      const tag =
        quick === long
          ? ""
          : f.estimated_minutes === quick
            ? "Quickest"
            : f.estimated_minutes === long
              ? "Longer"
              : "";
      return html`<label class="trn-fcard"
        ><input${attrs({ type: "radio", name, value: f.template.kind, checked: picked === f.template.kind })} />
        <span class="trn-fcard__body">
          <span class="trn-fcard__head"
            ><b>${title}</b>${tag === "" ? "" : html`<span class="trn-tag">${tag}</span>`}</span
          >
          <span class="trn-fcard__big"
            ><strong class="trn-fcard__num">${String(f.matches)}</strong>
            <small>${f.matches === 1 ? "match" : "matches"}</small></span
          >
          <span class="trn-fcard__time">about ${hm(f.estimated_minutes)}</span>
          <span class="trn-fcard__meta">${count(f.rounds, "round", "rounds")}</span>
          ${miniBracket(f.template.kind, size.teams, f.rounds)}
          <span class="trn-hint"
            >${note}${f.byes > 0 ? ` · ${count(f.byes, "bye", "byes")}` : ""}</span
          >
          <span class="trn-fcard__pick"
            ><span class="trn-fcard__off">Choose</span
            ><span class="trn-fcard__on">Chosen</span></span
          >
        </span></label
      >`;
    })}
  </div>`;
}

/** "4 teams", "5 teams, one bye", "6 teams, 2 left over", "10 teams: over the limit of 8". */
export function splitLine(s: Size): string {
  const byes = Math.max(0, ...s.formats.map((f) => f.byes));
  const base =
    s.team_size === 1 ? count(s.teams, "player", "players") : count(s.teams, "team", "teams");
  if (s.over_limit) return `${base}: over the limit of ${String(LIMIT)}`;
  if (s.left_over > 0) return `${base}, ${String(s.left_over)} left over`;
  return byes > 0 ? `${base}, ${byes === 1 ? "one bye" : `${String(byes)} byes`}` : base;
}

const sizeName = (n: number) => (n === 1 ? "Solo" : `Teams of ${String(n)}`);

/** Team size chips, the split cards and each size's formats; `preview` is null before the session exists. */
export function sizeBlock(
  teamSize: number,
  template: string | null,
  preview: Preview | null,
  mode = "team_best_of_n",
): Html {
  const sizes = [...new Set([1, 2, 3, 4, 5, teamSize])].sort((a, b) => a - b);
  const info = (n: number) => preview?.sizes.find((s) => s.team_size === n);
  return html`<div class="trn-sizeblock" data-for="one_match team_best_of_n">
    ${sizes.map((n) => html`<input${attrs({ type: "radio", name: "team_size", value: String(n), id: `size-${String(n)}`, class: "trn-size", checked: n === teamSize })} />`)}
    <p class="trn-sub">Team size</p>
    <div class="trn-seg">
      ${sizes.map((n) => html`<label for="size-${String(n)}" class="trn-seg__opt"><span>${n === 1 ? "Solo" : String(n)}</span></label>`)}
    </div>
    ${
      preview === null
        ? html`<p class="trn-hint">
            The preview of how the sign-ups split and of each format shows once the session is made,
            and follows every sign-up.
          </p>`
        : html`<p class="trn-sub">How ${String(preview.players)} split</p>
            <div class="trn-splits">
              ${sizes.map((n) => {
                const s = info(n);
                return s === undefined
                  ? ""
                  : html`<label
                      for="size-${String(n)}"
                      class="trn-split${s.over_limit ? " trn-split--over" : ""}"
                      ><b>${sizeName(n)}</b><span>${splitLine(s)}</span></label
                    >`;
              })}
            </div>`
    }
    <div class="trn-groups">
      ${sizes.map((n) => {
        const s = info(n);
        return html`<section
          class="trn-fgroup"
          data-size="${String(n)}"
          aria-label="Formats for ${sizeName(n)}"
        >
          <h3 class="trn-sub">
            Formats for
            ${s === undefined ? sizeName(n) : count(s.teams, n === 1 ? "player" : "team", n === 1 ? "players" : "teams")}
          </h3>
          ${s === undefined ? "" : html`<p class="trn-hint">Estimates include the breaks between rounds.</p>`}
          ${s === undefined ? "" : formatCards(s, template === null && mode === "one_match" ? "none" : template, `template_${String(n)}`)}
          <label class="trn-fnone" data-for="one_match"
            ><input${attrs({ type: "radio", name: `template_${String(n)}`, value: "none", checked: template === null && (mode === "one_match" || s === undefined || s.formats.length === 0) })} />
            No bracket: one match</label
          >
        </section>`;
      })}
    </div>
  </div>`;
}
