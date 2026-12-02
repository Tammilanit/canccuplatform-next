/*
 * The zone editor (step 3 plan U6; mockup 08), on top of static/studio.js's helpers. The map
 * places each region on the layout's grid and opens its detail; widgets reorder by drag or by
 * their buttons. The form becomes a `Zone` again, the Changes list says what differs from the zone
 * read, the real player previews it, and Go live saves it with the revision read.
 */
import { boxEditor } from "./studio-layout.js";
import { modeOf, perLayout, pinOf, wireModes } from "./studio-pool.js";
import { withWall } from "./studio-wall.js";
import { previewAt, screenPreview } from "./studio-screen-preview.js";

(() => {
  const studio = window.canccuStudio;
  const form = document.querySelector("form[data-zone]");
  if (!studio || !form) return;
  const { api, counted, failure, reloadWith, say, show, notice } = studio;
  const UNDO_MS = 10 * 60_000;
  const PREVIEW_MESSAGE = "canccu-screen-preview";
  const original = JSON.parse(form.dataset.zone);
  const undoKey = `canccu-studio-undo:${original.key}`;
  const url = `/api/screen/zones/${encodeURIComponent(original.key)}`;
  const regions = () => [...form.querySelectorAll("section[data-region]")];
  const entriesOf = (r) =>
    [...r.querySelectorAll("[data-widgets] li")].map((li) => JSON.parse(li.dataset.entry));

  // The boxes, the gallery and the hero role (studio-layout.js); a tap on a box opens its region.
  const layouts = perLayout(form, original);
  const boxes = boxEditor(form, { say, counted, tell: show, changed: () => changed() });
  // First of the change handlers, so the others see a box's way already set.
  wireModes(form, layouts.before());
  for (const pick of form.querySelectorAll("[data-pick]")) {
    pick.addEventListener("click", () => {
      for (const p of form.querySelectorAll("[data-pick]"))
        p.setAttribute("aria-pressed", String(p === pick));
      for (const r of regions()) r.hidden = r.dataset.region !== pick.dataset.pick;
    });
  }

  // A box that offers the pool has its own list only in its Own list way (sheet 01); a box that
  // keeps its list has one once the crew unticks the layout's widgets.
  const hasOwnList = (r) => {
    const mode = modeOf(r);
    return mode === null ? !r.querySelector("[name=layout_widgets]").checked : mode === "own";
  };
  const pinName = (r) => {
    const pin = r.querySelector("[name=pin]");
    return [...pin.options].find((o) => o.value === pin.value)?.textContent.trim() ?? "";
  };
  const makeOwn = (r) => {
    const box = r.querySelector("[name=layout_widgets]");
    if (box) box.checked = false;
  };
  // Each widget's seconds: its own, else the region's field, else the layout's default.
  const dwellOf = (r) => r.querySelector("[name=dwell_seconds]").value || r.dataset.layoutDwell;
  function refreshRegion(r) {
    const mode = modeOf(r);
    r.querySelector("[data-widgets]").classList.toggle(
      "canccu-studio-widgets--layout",
      mode === null && !hasOwnList(r),
    );
    r.querySelector("[data-own-list]").hidden = mode !== null && mode !== "own";
    for (const li of r.querySelectorAll("[data-widgets] li:not([data-own-dwell])")) {
      // A chip takes no turn (src/compose/build.ts, CHIPS): it has no seconds.
      const chip = JSON.parse(li.dataset.entry).widget === "next_chip";
      li.querySelector(".canccu-studio-widget__meta").textContent = chip
        ? say("zone.widget_chip")
        : say("zone.widget_dwell", { seconds: dwellOf(r) });
    }
    // The photo wall's settings show while the box lists a photo (src/studio/widget-settings.ts).
    const wall = r.querySelector("[data-photo-wall]");
    if (wall) wall.hidden = !entriesOf(r).some((e) => e.widget === "photo");
    // A switched-off item is skipped by the screens, so the box's summary leaves it out too.
    const names = [
      ...r.querySelectorAll("li:not(.canccu-studio-widget--off) .canccu-studio-widget__name"),
    ].map((n) => n.textContent);
    const shows = form.querySelector(`[data-pick="${CSS.escape(r.dataset.region)}"] [data-shows]`);
    if (!shows) return;
    shows.textContent =
      mode === "auto"
        ? say("mode.auto")
        : mode === "pin"
          ? say("mode.pinned_short", { widget: pinName(r) })
          : mode === "own"
            ? say("mode.own_short", { count: names.length })
            : names.length
              ? names.join(" → ")
              : say("zone.region_empty");
    for (const way of ["auto", "pin", "own"])
      shows.classList.toggle(`canccu-studio-map__shows--${way}`, mode === way);
  }

  form.addEventListener("click", (event) => {
    const move = event.target.closest("[data-widget-move]");
    const add = event.target.closest("[data-widget-add]");
    if (!move && !add) return;
    const region = event.target.closest("[data-region]");
    if (move) {
      const row = move.closest("li");
      const how = move.dataset.widgetMove;
      if (how === "up" && row.previousElementSibling) row.after(row.previousElementSibling);
      else if (how === "down" && row.nextElementSibling) row.before(row.nextElementSibling);
      else if (how === "remove") row.remove();
    } else {
      const choice = region.querySelector("[name=add]");
      const row = form
        .querySelector("template[data-widget-row]")
        .content.firstElementChild.cloneNode(true);
      row.dataset.entry = JSON.stringify({ widget: choice.value });
      row.querySelector(".canccu-studio-widget__name").textContent =
        choice.selectedOptions[0].textContent.trim();
      region.querySelector("[data-widgets]").append(row);
    }
    makeOwn(region);
    changed(region);
  });

  // An item's switch (#787 D3): off keeps it in its place, skipped by the screens; on drops the
  // setting. Either makes the widgets the box's own.
  form.addEventListener("change", (event) => {
    const on = event.target.closest?.("[data-widget-on]");
    if (!on) return;
    const row = on.closest("li");
    const entry = JSON.parse(row.dataset.entry);
    if (on.checked) delete entry.enabled;
    else entry.enabled = false;
    row.dataset.entry = JSON.stringify(entry);
    row.classList.toggle("canccu-studio-widget--off", !on.checked);
    makeOwn(row.closest("[data-region]"));
  });

  // The hero's turn as chips (#787 D4): the layout's own seconds leave the field empty.
  form.addEventListener("click", (event) => {
    const chip = event.target.closest?.("[data-dwell-chip]");
    if (!chip) return;
    const region = chip.closest("[data-region]");
    const seconds = chip.dataset.dwellChip;
    region.querySelector("[name=dwell_seconds]").value =
      seconds === region.dataset.layoutDwell ? "" : seconds;
    for (const c of region.querySelectorAll("[data-dwell-chip]"))
      c.setAttribute("aria-pressed", String(c === chip));
    changed(region);
  });

  // Drag a row by its handle (or anywhere on it) to another place in the same list. A row only
  // ever moves within its list, so its place at the end tells whether the order changed.
  let dragged = null;
  let draggedFrom = -1;
  const placeOf = (row) => [...row.parentElement.children].indexOf(row);
  form.addEventListener("dragstart", (event) => {
    dragged = event.target.closest?.("[data-widgets] li") ?? null;
    if (!dragged) return;
    draggedFrom = placeOf(dragged);
    event.dataTransfer.effectAllowed = "move";
  });
  form.addEventListener("dragover", (event) => {
    const over = event.target.closest?.("[data-widgets] li");
    if (!dragged || !over || over === dragged || over.parentElement !== dragged.parentElement)
      return;
    event.preventDefault();
    const box = over.getBoundingClientRect();
    if (event.clientY > box.top + box.height / 2) over.after(dragged);
    else over.before(dragged);
  });
  form.addEventListener("dragend", () => {
    if (!dragged) return;
    const region = dragged.closest("[data-region]");
    const moved = placeOf(dragged) !== draggedFrom;
    dragged = null;
    // A drop back in place leaves the box on the layout's widgets, so it keeps following them.
    if (!moved) return;
    makeOwn(region);
    changed(region);
  });

  // Key order apart: a theme's props in another order are no change.
  const canonical = (value) =>
    JSON.stringify(value, (_, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort())
        : v,
    );

  /**
   * The first photo wall whose seconds the API would refuse (contracts/screen.md, Photos): only a
   * box that lists a photo saves them. The browser's own check skips a region not on screen, and
   * Preview is no submit, so the page checks before either sends.
   */
  function badWallSeconds() {
    for (const r of regions()) {
      // An automatic or pinned box saves no list, so no wall either.
      if (r.querySelector("[data-own-list]").hidden) continue;
      const field = r.querySelector("[data-photo-wall] [name=photo_seconds]");
      if (!field || field.value === "" || !entriesOf(r).some((e) => e.widget === "photo")) continue;
      const n = Number(field.value);
      if (!Number.isInteger(n) || n < 5 || n > 60) return field;
    }
    return null;
  }
  /** False, with the region opened, the field focused and the notice saying why, when refused. */
  function sendable() {
    const field = badWallSeconds();
    if (field === null) return true;
    const region = field.closest("[data-region]");
    if (region.hidden)
      form.querySelector(`[data-pick="${CSS.escape(region.dataset.region)}"]`)?.click();
    show(say("photo_wall.seconds_invalid"));
    field.focus();
    return false;
  }

  // The zone the form says, on top of what was read, so fields Studio does not edit are kept.
  function zone() {
    const f = form.elements;
    const z = structuredClone(original);
    delete z.revision;
    z.name = f.name.value.trim();
    for (const name of ["header", "ticker_speed"]) z[name] = f[name].value || null;
    for (const name of ["hub_qr", "smoothness"]) z[name] = f[name].value;
    const screenName = form.querySelector("[name=screen_name]");
    if (screenName) z.screen_name = screenName.value;
    z.sound = { enabled: f.sound_enabled.checked, device_id: f.sound_device.value || null };
    const box = layouts.box(z);
    const before = layouts.before();
    for (const r of regions()) {
      const id = r.dataset.region;
      const s = { ...(box.regions[id] || {}) };
      const listed = entriesOf(r);
      const entries = withWall(r, listed);
      // A wall setting on the layout's widgets makes them the box's own, so the setting is kept.
      const changedWall = canonical(entries) !== canonical(listed);
      // Automatic or pinned, a pool box has no list: the wall's fields are out of sight then.
      if (!hasOwnList(r) && (modeOf(r) !== null || !changedWall)) delete s.widgets;
      else s.widgets = entries;
      const set = (name, value, fallback) => {
        if (value === fallback && !(name in (before[id] || {}))) Reflect.deleteProperty(s, name);
        else s[name] = value;
      };
      // The hero's default is the Director's (contracts/screen.md, The Director).
      // A pool box is the Director's while it has no list of its own (contracts/screen.md, The
      // pool); with one, a list's turns are the default, the hero's the Director's.
      // Automatic or pinned, its turns are out of sight: they stay as stored.
      const director = r.dataset.rotation === "director";
      if (modeOf(r) === null || s.widgets)
        set(
          "rotation",
          r.querySelector("[name=rotation]").value,
          director ? "director" : "sequence",
        );
      const indicator = r.querySelector("[name=indicator]");
      if (indicator) set("indicator", indicator.value, "line");
      set("idle", r.querySelector("[name=idle]").value || "logo", "logo");
      set("skip_empty", r.querySelector("[name=skip_empty]").checked, true);
      const dwell = r.querySelector("[name=dwell_seconds]").value;
      if (dwell === "") delete s.dwell_seconds;
      else s.dwell_seconds = Number(dwell);
      pinOf(r, s);
      if (Object.keys(s).length > 0) box.regions[id] = s;
      else Reflect.deleteProperty(box.regions, id);
    }
    boxes.apply(box);
    layouts.finish(z, box);
    return z;
  }

  // Changes: each control that differs from the page as drawn, by its label, then each region
  // whose widgets differ, by the widgets' names.
  const shown = (el, value) => {
    if (el.type === "checkbox") return say(value ? "change.on" : "change.off");
    if (el.tagName === "SELECT")
      return [...el.options].find((o) => o.value === value)?.textContent.trim() ?? value;
    return value === "" ? `${say("change.default")} (${el.placeholder || "–"})` : value;
  };
  const valueOf = (el) => (el.type === "checkbox" ? el.checked : el.value);
  const controls = [...form.elements].filter(
    (el) => el.name && el.name !== "add" && el.type !== "submit",
  );
  const before = new Map(controls.map((el) => [el, valueOf(el)]));
  // A box's way and its pin, and the pool's switches, say their change in words of their own.
  const own = (el) => el.type === "radio" || el.name === "pin" || el.name === "pool_widget";
  const wayOf = (r) => [modeOf(r), r.querySelector("[name=pin]")?.value ?? ""];
  const waysBefore = new Map(regions().map((r) => [r, wayOf(r)]));
  function wayLines() {
    const lines = [];
    for (const [r, [mode, pin]] of waysBefore) {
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
  }
  const widgetsBefore = new Map(regions().map((r) => [r, entriesOf(r)]));
  const nameOfWidget = (r, entry) =>
    r
      .querySelector(`[name=add] option[value="${CSS.escape(String(entry.widget))}"]`)
      ?.textContent.trim() ?? String(entry.widget);
  function changes() {
    const lines = [];
    for (const [el, was] of before) {
      const now = valueOf(el);
      if (now === was || own(el)) continue;
      const label =
        form.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent.trim() ?? el.name;
      const region = el.closest("[data-region]");
      const what = region ? `${region.dataset.label}: ${label}` : label;
      lines.push(say("change.field", { what, from: shown(el, was), to: shown(el, now) }));
    }
    for (const [r, was] of widgetsBefore) {
      const now = entriesOf(r);
      // An item is the same item switched on or off, so the switch is its own line.
      const key = (e) => JSON.stringify({ ...e, enabled: undefined });
      const region = r.dataset.label;
      for (const e of now) {
        const old = was.find((w) => key(w) === key(e));
        if (old && (old.enabled === false) !== (e.enabled === false))
          lines.push(
            say(e.enabled === false ? "change.switched_off" : "change.switched_on", {
              region,
              widget: nameOfWidget(r, e),
            }),
          );
      }
      const gone = was.filter((e) => !now.some((n) => key(n) === key(e)));
      const added = now.filter((e) => !was.some((w) => key(w) === key(e)));
      for (const e of added)
        lines.push(say("change.added", { region, widget: nameOfWidget(r, e) }));
      for (const e of gone)
        lines.push(say("change.removed", { region, widget: nameOfWidget(r, e) }));
      // The widgets both lists hold, in each list's order: a move among them is a new order.
      const kept = (list, other) =>
        list
          .filter((e) => other.some((o) => key(o) === key(e)))
          .map(key)
          .join();
      if (kept(now, was) !== kept(was, now)) lines.push(say("change.order", { region }));
    }
    return [...boxes.changes(), ...wayLines(), ...lines];
  }
  const list = form.querySelector("[data-changes]");
  const unsaved = form.querySelector("[data-unsaved]");
  const save = form.querySelector("[data-save]");
  const discard = form.querySelector("[data-discard]");
  // A gap is a warning, not a change: it never enables Go live, and saving with it is allowed.
  function changed(region) {
    if (region) refreshRegion(region);
    const lines = changes();
    list.replaceChildren(
      ...(lines.length ? lines : [say("change.none")]).map((line) => {
        const li = document.createElement("li");
        li.textContent = line;
        if (!lines.length) li.className = "canccu-muted";
        return li;
      }),
      ...boxes.gapLines(),
    );
    unsaved.hidden = lines.length === 0;
    save.disabled = lines.length === 0;
    discard.disabled = lines.length === 0;
  }
  form.addEventListener("input", (event) => changed(event.target.closest("[data-region]")));
  form.addEventListener("change", (event) => changed(event.target.closest("[data-region]")));
  regions().forEach(refreshRegion);
  // A layout picked in the gallery is a change from the first moment.
  changed();
  // Discard goes back to the zone as saved, also from a layout picked in the gallery.
  discard.addEventListener("click", () => location.assign(location.pathname));
  // Another layout redraws the page with it, so changes not yet live would be lost.
  const picked = (form.dataset.layout || null) !== original.layout_id;
  for (const link of form.querySelectorAll("[data-layout-pick]")) {
    link.addEventListener("click", (event) => {
      if (changes().length > (picked ? 1 : 0) && !window.confirm(say("layout.discard")))
        event.preventDefault();
    });
  }

  // A true preview: the server composes the zone as it would be saved, and the real player draws it.
  // A missing layout is previewed as the Pulse the page drew; saving keeps the zone's own id.
  const drawn = form.dataset.layoutDrawn;
  const previewed = () => (drawn ? { ...zone(), layout_id: drawn } : zone());
  const frame = form.querySelector("iframe[data-preview]");
  form.querySelector("[data-zone-preview]").addEventListener("click", async () => {
    if (!sendable()) return;
    const at = previewAt(document);
    const query = at === null ? "" : `?at=${encodeURIComponent(at)}`;
    const r = await api("POST", `${url}/preview${query}`, previewed());
    if (!r.ok) return show(failure(r));
    frame.contentWindow.postMessage({ type: PREVIEW_MESSAGE, state: r.data }, location.origin);
  });

  screenPreview(document, { api, failure, say, zone: previewed });

  async function put(body) {
    const r = await api("PUT", url, body);
    if (r.status === 409 && r.data?.error?.code === "version_conflict") {
      const again = document.createElement("button");
      again.type = "button";
      again.className = "canccu-button canccu-button--secondary canccu-button--sm";
      again.textContent = say("zone.reload");
      again.addEventListener("click", () => location.reload());
      show(say("zone.conflict"), again);
      return null;
    }
    if (!r.ok) {
      show(failure(r));
      return null;
    }
    return r.data;
  }

  // Undo for 10 minutes: the page keeps the zone it replaced and saves it back (contracts/screen.md, Preview).
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!sendable()) return;
    const saved = await put({ ...zone(), revision: original.revision });
    if (saved === null) return;
    if (saved.revision !== original.revision) {
      const kept = { ...original };
      delete kept.revision;
      sessionStorage.setItem(
        undoKey,
        JSON.stringify({ zone: kept, revision: saved.revision, until: Date.now() + UNDO_MS }),
      );
    }
    reloadWith(say("zone.saved"));
  });
  const undo = JSON.parse(sessionStorage.getItem(undoKey) || "null");
  if (undo && undo.until > Date.now() && undo.revision === original.revision) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "canccu-button canccu-button--secondary canccu-button--sm";
    button.textContent = say("zone.undo");
    button.addEventListener("click", async () => {
      if ((await put({ ...undo.zone, revision: original.revision })) === null) return;
      sessionStorage.removeItem(undoKey);
      reloadWith(say("zone.undone"));
    });
    setTimeout(() => button.remove(), undo.until - Date.now());
    show(notice?.hidden ? say("zone.saved") : notice.textContent, button);
  } else sessionStorage.removeItem(undoKey);
})();
