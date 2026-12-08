// The zone editor's photo wall settings (contracts/screen.md, Photos), split from studio-zone.js.

/** The settings show while the box lists a photo (src/studio/widget-settings.ts). */
export function showWall(r, entries) {
  const wall = r.querySelector("[data-photo-wall]");
  if (wall) wall.hidden = !entries.some((e) => e.widget === "photo");
}

/**
 * The box's entries with the photo wall's settings on each `photo` entry: only the props that
 * differ from the wall's defaults (contracts/screen.md, Photos), so an untouched wall saves none.
 */
export function withWall(r, entries) {
  const wall = r.querySelector("[data-photo-wall]");
  if (!wall) return entries;
  const seconds = wall.querySelector("[name=photo_seconds]").value;
  const order = wall.querySelector("[name=photo_order]").value;
  const pop = wall.querySelector("[name=pop_new]").checked;
  return entries.map((e) => {
    if (e.widget !== "photo") return e;
    const props = { ...(e.props || {}) };
    for (const key of ["photo_seconds", "order", "pop_new"]) Reflect.deleteProperty(props, key);
    if (seconds !== "") props.photo_seconds = Number(seconds);
    if (order !== "newest") props.order = order;
    if (!pop) props.pop_new = false;
    const next = { ...e, props };
    if (Object.keys(props).length === 0) delete next.props;
    return next;
  });
}
