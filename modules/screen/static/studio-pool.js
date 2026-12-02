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

/** A box's pin from its select: one widget entry, or none. */
export function pinOf(region, settings) {
  const pin = region.querySelector("[name=pin]");
  if (!pin) return;
  const stored = pin.dataset.stored ? JSON.parse(pin.dataset.stored) : null;
  if (pin.value) settings.pin = stored?.widget === pin.value ? stored : { widget: pin.value };
  else Reflect.deleteProperty(settings, "pin");
}
