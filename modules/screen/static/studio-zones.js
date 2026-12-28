/*
 * Zones and layouts (#1706), on studio.js's helpers: "New zone" asks a name only and makes the key
 * from it (studio-zone-key.js), a number added when another zone has it, then opens the new zone;
 * the Movement card's save is studio-motion.js. A new zone's Pulse hero counts down to the next
 * item, as the contract has Studio offer first.
 */
import { zoneKey } from "./studio-zone-key.js";
import "./studio-motion.js";

/** Adds the zone `form` names through studio.js's helpers, then opens it with `go`. */
export function newZone(form, { api, failure, show }, go) {
  const add = (name, taken) =>
    api("POST", "/api/screen/zones", {
      key: zoneKey(name, taken),
      name,
      regions: { hero: { idle: "next" } },
    });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = form.elements.name.value.trim();
    let r = await add(name, form.dataset.taken.split(" "));
    // Someone added a zone with that key since the page was read: once more, with today's keys.
    if (r.status === 409) {
      const now = await api("GET", "/api/screen/zones");
      if (now.ok)
        r = await add(
          name,
          now.data.zones.map((z) => z.key),
        );
    }
    if (!r.ok) return show(failure(r));
    go(`/admin/screen/zones/${encodeURIComponent(r.data.key)}`);
  });
}

const studio = window.lanstageStudio;
const form = document.querySelector("form[data-new-zone]");
if (studio && form) newZone(form, studio, (url) => location.assign(url));
