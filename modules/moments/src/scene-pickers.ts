/**
 * The Scenes editor's pickers (#1705): nothing is typed. A zone's layout is picked by its small
 * picture and Studio's name (Screen's `GET /internal/screen/layouts`), the run of show's kinds by
 * name (the agenda's `GET /internal/agenda/kinds`), the zones by name. Each is radios or
 * checkboxes, so it works without a script; a stored value the event no longer has stays picked
 * and says so. The pictures are SVG, as the pages' CSP allows no inline style.
 */
import type { Html } from "@lanstage/ui";
import { html } from "@lanstage/ui";
import type { LayoutChoice } from "./cues/screen.js";
import type { ZoneName } from "./page-kit.js";

/** "As the zone has it": a plain grid, as the drawing shows it. */
const ZONE_OWN: LayoutChoice = {
  id: "",
  name: "As the zone has it",
  aspect: "16:9",
  grid: { columns: 3, rows: 2 },
  areas: [1, 2, 3].flatMap((column) => [1, 2].map((row) => ({ column, row, columns: 1, rows: 1 }))),
};

/** A layout's boxes in miniature, at its own shape. */
export function layoutThumb(l: LayoutChoice): Html {
  const [w, h] = l.aspect.split(":").map(Number);
  const tall = w !== undefined && h !== undefined && h > w;
  const { columns, rows } = l.grid;
  return html`<svg
    class="moments-thumb${tall ? " moments-thumb--tall" : ""}"
    viewBox="0 0 ${columns} ${rows}"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    ${l.areas.map(
      (a) =>
        html`<rect
          x="${a.column - 1 + 0.08}"
          y="${a.row - 1 + 0.08}"
          width="${Math.max(0.1, a.columns - 0.16)}"
          height="${Math.max(0.1, a.rows - 0.16)}"
        />`,
    )}
  </svg>`;
}

/** A stored layout Screen did not list; only when Screen answered is it known to be gone. */
const unlisted = (id: string, answered: boolean): LayoutChoice => ({
  ...ZONE_OWN,
  id,
  name: `${id.replaceAll("_", " ")}${answered ? " (no longer in the theme)" : ""}`,
  areas: [{ column: 1, row: 1, columns: 3, rows: 2 }],
});

/**
 * One zone's layout: a closed list of pictures and names, "As the zone has it" first. Its face
 * shows the stored pick; static/moments.js keeps it on the one picked since.
 */
export function layoutPicker(
  zone: string,
  label: string,
  current: string | undefined,
  layouts: readonly LayoutChoice[] | null,
): Html {
  const known = layouts ?? [];
  const stored = current ?? "";
  const options = [
    ZONE_OWN,
    ...known,
    ...(stored === "" || known.some((l) => l.id === stored)
      ? []
      : [unlisted(stored, layouts !== null)]),
  ];
  const picked = options.find((l) => l.id === stored) ?? ZONE_OWN;
  const face = (l: LayoutChoice) =>
    html`${layoutThumb(l)}<span class="moments-pick__name">${l.name}</span>`;
  return html`<div class="lanstage-field moments-pick-field">
    <p class="lanstage-field__label" id="layout-${zone}-label">${label}</p>
    <details class="moments-pick">
      <summary class="lanstage-input moments-pick__face" aria-describedby="layout-${zone}-label">
        <span data-pick-face>${face(picked)}</span>
      </summary>
      <div class="moments-pick__menu" role="radiogroup" aria-labelledby="layout-${zone}-label">
        ${options.map(
          (l) =>
            html`<label class="moments-pick__opt"
              ><input
                type="radio"
                name="layout_${zone}"
                value="${l.id}"
                ${l.id === picked.id ? "checked" : ""}
              />${face(l)}</label
            >`,
        )}
      </div>
    </details>
    ${
      layouts === null
        ? html`<p class="lanstage-field__hint">
            The screens do not answer just now: only the layout picked so far is listed.
          </p>`
        : ""
    }
  </div>`;
}

/** A checkbox chip; `x` marks a picked one as removable (the drawing's ×). */
export function choiceChip(
  name: string,
  value: string,
  label: string,
  checked: boolean,
  o: { type?: "checkbox" | "radio"; x?: boolean } = {},
): Html {
  return html`<label class="lanstage-chip moments-choice-chip"
    ><input
      type="${o.type ?? "checkbox"}"
      name="${name}"
      value="${value}"
      ${checked ? "checked" : ""}
    /><span>${label}</span
    >${o.x === true ? html`<span class="moments-chip-x" aria-hidden="true">×</span>` : ""}</label
  >`;
}

/**
 * A run-of-show reason's kinds: the picked ones as chips that a tap takes off, then "+ Kind" with
 * the event's other kinds. A picked kind the event no longer has stays and says so.
 */
export function kindChips(
  name: string,
  picked: readonly string[],
  kinds: readonly { key: string; name: string }[] | null,
  kindName: (key: string) => string,
): Html {
  const known = new Set((kinds ?? []).map((k) => k.key));
  const rest = (kinds ?? []).filter((k) => !picked.includes(k.key));
  return html`<div class="lanstage-chips moments-kinds">
    ${picked.map((k) =>
      choiceChip(
        name,
        k,
        kinds === null || known.has(k) ? kindName(k) : `${kindName(k)} (no longer a kind)`,
        true,
        { x: true },
      ),
    )}
    ${
      rest.length === 0
        ? ""
        : html`<details class="moments-kinds__more">
            <summary class="lanstage-chip">+ Kind</summary>
            <div class="lanstage-chips">
              ${rest.map((k) => choiceChip(name, k.key, k.name, false))}
            </div>
          </details>`
    }
  </div>`;
}

/** "Every zone" or "Only some…" with the zones by name; a stored zone that is gone says so. */
export function zonesPick(
  picked: readonly string[],
  zones: readonly string[],
  zoneName: ZoneName,
): Html {
  const listed = [...zones, ...picked.filter((z) => !zones.includes(z))];
  return html`<fieldset class="moments-fieldset moments-zones">
    <legend class="lanstage-field__label">Zones</legend>
    <div class="lanstage-chips">
      ${choiceChip("zone_mode", "every", "Every zone", picked.length === 0, { type: "radio" })}
      ${choiceChip("zone_mode", "some", "Only some…", picked.length > 0, { type: "radio" })}
    </div>
    <div class="lanstage-chips moments-zones__some" role="group" aria-label="The zones">
      ${listed.map((z) =>
        choiceChip(
          "zone",
          z,
          zones.includes(z) ? zoneName(z) : `${zoneName(z)} (no longer a zone)`,
          picked.includes(z),
        ),
      )}
    </div>
  </fieldset>`;
}
