// The zone editor's boxes per layout and the zone's pool (contracts/screen.md, Box settings per
// layout and The pool; #923 D1, D3, D12). The page edits one layout's boxes at a time: the zone's
// own (`regions`), or another layout's (`regions_by_layout`) under a tab. A newly picked layout
// for the zone brings its own boxes, and the old layout keeps its boxes for when it comes back.

/** The edited layout's settings and where the form writes them; see zone() in studio-zone.js. */
export function perLayout(form, original) {
  const editing = form.dataset.editing || null;
  const own = original.layout_id || "pulse";
  const picked = form.dataset.layout || "pulse";
  const byLayout = original.regions_by_layout || {};
  const moved = editing === null && picked !== own;
  return {
    /** The settings the page drew, which unchanged fields are compared against. */
    before() {
      if (editing !== null) return byLayout[editing] || {};
      return moved ? byLayout[picked] || {} : original.regions;
    },
    /** The object whose `regions` the form fills: the zone itself, or a holder for a tab. */
    box(z) {
      if (editing !== null) return { regions: structuredClone(byLayout[editing] || {}) };
      if (moved) z.regions = structuredClone(byLayout[picked] || {});
      return z;
    },
    /** Puts a tab's boxes in place, moves the old layout's aside, and sets the pool. */
    finish(z, box) {
      const next = structuredClone(byLayout);
      if (editing !== null) {
        if (Object.keys(box.regions).length > 0) next[editing] = box.regions;
        else Reflect.deleteProperty(next, editing);
      } else if (moved) {
        if (Object.keys(original.regions).length > 0) next[own] = original.regions;
        Reflect.deleteProperty(next, picked);
      }
      z.regions_by_layout = next;
      const off = [...form.querySelectorAll("[name=pool_widget]")].filter((el) => !el.checked);
      z.pool = { exclude: off.map((el) => el.value) };
    },
  };
}

/** A box's way (sheet 01): `auto`, `pin` or `own`; null for a box that keeps its own list. */
export function modeOf(region) {
  return [...region.querySelectorAll("[data-mode]")].find((el) => el.checked)?.value ?? null;
}

/**
 * The three ways' controls: picking a widget picks the pin's way, the pin's way picks a widget
 * when none is, and a box that takes its own list starts on a list's default turns (the hero's
 * stay the Director's) unless its settings name others.
 */
export function wireModes(form, before) {
  form.addEventListener("change", (event) => {
    const region = event.target.closest?.("[data-region]");
    if (!region) return;
    const pin = region.querySelector("[name=pin]");
    if (event.target === pin) region.querySelector('[data-mode="pin"]').checked = true;
    if (event.target.dataset?.mode === "pin" && pin && !pin.value)
      pin.value = pin.options[0]?.value ?? "";
    const rotation = region.querySelector("[name=rotation]");
    const stored = "rotation" in (before[region.dataset.region] || {});
    if (event.target.dataset?.mode === "own" && !stored)
      rotation.value = region.dataset.rotation === "director" ? "director" : "sequence";
  });
}

/** A box's pin from its way: one widget entry; none when automatic; as stored with its own list. */
export function pinOf(region, settings) {
  const mode = modeOf(region);
  if (mode === null) return;
  const pin = region.querySelector("[name=pin]");
  const stored = pin.dataset.stored ? JSON.parse(pin.dataset.stored) : null;
  if (mode === "pin" && pin.value)
    settings.pin = stored?.widget === pin.value ? stored : { widget: pin.value };
  else if (mode !== "own") Reflect.deleteProperty(settings, "pin");
  // Own list: the list wins (contracts/screen.md, The pool), so a stored pin is left as it is.
}
