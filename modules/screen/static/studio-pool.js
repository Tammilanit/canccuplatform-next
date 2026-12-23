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

/**
 * Whether a box has a list of its own: a box that offers the pool in its Own list way only
 * (sheet 01), a box that keeps its list once the crew unticks the layout's widgets.
 */
export function hasOwnList(region) {
  const mode = modeOf(region);
  return mode === null ? !region.querySelector("[name=layout_widgets]").checked : mode === "own";
}

/** An edit of a box's list makes it the box's own (a pool box's list shows in that way only). */
export function makeOwn(region) {
  const box = region.querySelector("[name=layout_widgets]");
  if (box) box.checked = false;
}

/** The pinned widget's name, as its picker says it. */
export function pinName(region) {
  const pin = region.querySelector("[name=pin]");
  return [...pin.options].find((o) => o.value === pin.value)?.textContent.trim() ?? "";
}

/**
 * The Changes lines of the boxes' ways and the pool's switches against the page as drawn:
 * "Hero pinned to Bracket", "Photo switched off". `before` holds each control's first value.
 */
export function wayChanges(form, regions, before, say) {
  const wayOf = (r) => [modeOf(r), r.querySelector("[name=pin]")?.value ?? ""];
  const drawn = new Map(regions.map((r) => [r, wayOf(r)]));
  return () => {
    const lines = [];
    for (const [r, [mode, pin]] of drawn) {
      const [now, pinNow] = wayOf(r);
      if (now === mode && (now !== "pin" || pinNow === pin)) continue;
      const region = r.dataset.label;
      lines.push(say(`change.mode_${now}`, { region, widget: now === "pin" ? pinName(r) : "" }));
    }
    for (const el of form.querySelectorAll("[name=pool_widget]")) {
      if (el.checked === before.get(el)) continue;
      const widget = form.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent.trim();
      lines.push(say(el.checked ? "change.pool_on" : "change.pool_off", { widget }));
    }
    return lines;
  };
}

/** A box's list shows in its Own list way only; a box that keeps its list dims the layout's. */
export function showWay(region) {
  const mode = modeOf(region);
  region
    .querySelector("[data-widgets]")
    .classList.toggle("lanstage-studio-widgets--layout", mode === null && !hasOwnList(region));
  region.querySelector("[data-own-list]").hidden = mode !== null && mode !== "own";
}

/**
 * A box's tile on the map: its way ("Automatic", "Pinned: Bracket", "Own list: 2"), else the
 * items it plays. A switched-off item is skipped by the screens, so it is left out here too.
 */
export function tileText(tile, region, say) {
  const mode = modeOf(region);
  const names = [
    ...region.querySelectorAll(
      "li:not(.lanstage-studio-widget--off) .lanstage-studio-widget__name",
    ),
  ].map((n) => n.textContent);
  tile.textContent =
    mode === "auto"
      ? say("mode.auto")
      : mode === "pin"
        ? say("mode.pinned_short", { widget: pinName(region) })
        : mode === "own"
          ? say("mode.own_short", { count: names.length })
          : names.length
            ? names.join(" → ")
            : say("zone.region_empty");
  for (const way of ["auto", "pin", "own"])
    tile.classList.toggle(`lanstage-studio-map__shows--${way}`, mode === way);
}

const HAND_SET = ["widgets", "pin", "area", "hidden"];

/**
 * A living zone with a box set by hand, as the hold on the shape it plays (#1496, U3 A), else
 * null: the living settings stay under `living` for the let-go, as a layout pick keeps a layout's.
 */
export function heldOn(z, original, shape) {
  const set = Object.values(z.regions).some((s) => HAND_SET.some((k) => s[k] != null));
  if (z.layout_id !== "living" || shape === null || !set) return null;
  const byLayout = { ...z.regions_by_layout, living: original.regions };
  Reflect.deleteProperty(byLayout, shape);
  return { ...z, layout_id: shape, regions_by_layout: byLayout };
}
