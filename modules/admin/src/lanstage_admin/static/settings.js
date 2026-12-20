// The Settings form's save bar (docs/design/mockups.html, sheet 4). Each control carries what is
// saved (data-lanstage-was, in the words control_value in forms.py writes); the bar counts the
// controls that differ, each shows "Was 45." while it does, and Undo puts them back. Save posts
// without leaving the page, so a save that fails keeps the change in the form. Without this script
// the form posts as usual and the server answers the same states. The form also posts the values
// it was built from (was.<key>), so after a conflict only the fields the user changed keep what
// they typed (settings_form.kept_after_conflict). The controls (controls.py, #732): a quick pick
// or a stepper's button sets its number, a row of chips reads as the ticked values, a link's
// preview follows the typing, and this device's time zone joins the zone list's Suggested.
const FORM = "form[data-lanstage-settings]";
const phone = matchMedia("(max-width: 1099.98px)");
// One save at a time: an edit while a save is out must not enable Save again (refresh).
let saving = false;

const read = (el) => {
  if (el.type === "checkbox") return el.checked ? "on" : "";
  if (el.tagName === "FIELDSET")
    return [...el.querySelectorAll("input:checked")]
      .map((chip) => chip.value)
      .join(", ");
  if ("lanstageList" in el.dataset) {
    const parts = el.value.split(",").map((part) => part.trim());
    return parts.filter(Boolean).join(", ");
  }
  return el.value;
};

function refresh() {
  const form = document.querySelector(FORM);
  if (!form) return;
  let changed = 0;
  let bad = 0;
  for (const el of form.querySelectorAll("[data-lanstage-was]")) {
    const field = el.closest(".lanstage-field");
    const differs = read(el) !== el.dataset.lanstageWas;
    const invalid = !el.checkValidity();
    if (differs) changed++;
    if (invalid) bad++;
    field.querySelector("[data-lanstage-was-hint]").hidden = !differs || invalid;
    const error = field.querySelector("[data-lanstage-error]");
    if (error) {
      error.hidden = !invalid;
      // An emptied field is not out of bounds: it has no value at all.
      error.textContent = el.validity.valueMissing
        ? "Needs a value."
        : error.dataset.lanstageError;
    }
    if (invalid) el.setAttribute("aria-invalid", "true");
    else el.removeAttribute("aria-invalid");
  }
  // Saved and a change are never shown together.
  if (changed) form.querySelector("[data-lanstage-saved]")?.remove();
  const text = form.querySelector("[data-lanstage-count]");
  text.textContent = bad
    ? `${bad} ${bad === 1 ? "field needs" : "fields need"} fixing before you can save`
    : `${changed} ${changed === 1 ? "change" : "changes"} not saved`;
  text.classList.toggle("is-down", bad > 0);
  form.querySelector("[data-lanstage-save]").disabled = bad > 0 || saving;
  form.querySelector("[data-lanstage-savebar]").hidden = !changed && !bad;
}

// Opens only a web address, as the server's preview does (controls.preview).
const WEB = /^https?:\/\/[^\s/?#]+\S*$/;
function preview(el) {
  const link = el
    .closest(".lanstage-field")
    ?.querySelector("[data-lanstage-preview]");
  if (!link) return;
  const page = WEB.test(el.value) ? el.value : "";
  link.hidden = !page;
  link.href = page;
  link.textContent = page ? `Open ${page}` : "";
}

function undo(form) {
  for (const el of form.querySelectorAll("[data-lanstage-was]")) {
    if (el.type === "checkbox") el.checked = el.dataset.lanstageWas === "on";
    else if (el.tagName === "FIELDSET") {
      const was = el.dataset.lanstageWas.split(", ");
      for (const chip of el.querySelectorAll("input"))
        chip.checked = was.includes(chip.value);
    } else el.value = el.dataset.lanstageWas;
    if (el.type === "url") preview(el);
    if (el.type === "number") stripValue(el);
  }
  form.querySelector("[data-lanstage-failed]")?.remove();
  form.querySelector("[data-lanstage-unanswered]").hidden = true;
  form.querySelector("[data-lanstage-save]").textContent = "Save";
  refresh();
}

// Caddy answers 502 for a part that is down: to the organiser, that is no answer. Any redirect
// but the saved one went to sign-in: for an ended session (pages.not_signed_in), or for a session
// whose role was taken (pages.page_error_handler), where the sign-in page shows "No role yet"
// and signing in again would not help.
function unsaved(res, page) {
  const kept = "Your change is still in the form.";
  if (!res || res.status >= 500) return `The platform didn't answer. ${kept}`;
  if (res.redirected && page?.querySelector("[data-lanstage-no-role]"))
    return `You no longer have a role here, so this can't be saved. Ask an event owner. ${kept}`;
  if (res.redirected)
    return `You were signed out. Sign in again in another tab, then save again. ${kept}`;
  return `The platform refused the change (HTTP ${res.status}). ${kept}`;
}

// Posts the form; true when the save went through and the page is on its way to "Saved".
async function post(form) {
  let res = null;
  try {
    // Followed, so the two 303s can be told apart: a saved form goes to its page with "Saved",
    // an ended session to sign-in.
    res = await fetch(location.pathname, {
      method: "POST",
      body: new URLSearchParams(new FormData(form)),
    });
  } catch {
    // Nothing answered; the form keeps the change below.
  }
  if (res?.redirected && new URL(res.url).searchParams.has("saved")) {
    location.assign(res.url);
    return true;
  }
  // A refused save answers the form again, with what was typed and why (settings_form.py).
  const page = res?.headers.get("content-type")?.startsWith("text/html")
    ? new DOMParser().parseFromString(await res.text(), "text/html")
    : null;
  const next = res && !res.redirected ? page?.querySelector(FORM) : null;
  if (next) {
    form.replaceWith(next);
  } else {
    form.querySelector("[data-lanstage-failed]")?.remove();
    const notice = form.querySelector("[data-lanstage-unanswered]");
    notice.querySelector(".lanstage-notice__body > p:last-child").textContent =
      unsaved(res, page);
    notice.hidden = false;
    form.querySelector("[data-lanstage-save]").textContent = "Save again";
  }
  return false;
}

async function save(form) {
  if (saving) return;
  saving = true;
  refresh();
  let leaving = false;
  try {
    leaving = await post(form);
  } finally {
    // Saved: Save stays off while the page goes to "Saved".
    if (!leaving) {
      saving = false;
      refresh();
      document
        .querySelector(`${FORM} .lanstage-notice`)
        ?.scrollIntoView({ block: "nearest" });
    }
  }
}

/** A field's timing strip (#1184) names the value as it is typed: "7 min". */
function stripValue(input) {
  const field = input.closest?.(".lanstage-field");
  for (const mark of field?.querySelectorAll?.("[data-lanstage-strip-value]") ??
    [])
    mark.textContent = `${input.value} ${mark.dataset.lanstageStripUnit}`.trim();
}

document.addEventListener("input", (event) => {
  if (event.target?.type === "url") preview(event.target);
  if (event.target?.type === "number") stripValue(event.target);
  refresh();
});
document.addEventListener("change", refresh);
// A quick pick or a stepper's button: the number changes as if typed, so the bar counts it.
document.addEventListener("click", (event) => {
  const button =
    event.target.closest("[data-lanstage-pick]") ??
    event.target.closest("[data-lanstage-step]");
  const input = button && document.getElementById(button.dataset.lanstageFor);
  if (!input) return;
  if ("lanstagePick" in button.dataset) input.value = button.dataset.lanstagePick;
  // stepUp keeps the number inside its min and max.
  else if (button.dataset.lanstageStep === "-1") input.stepDown();
  else input.stepUp();
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
document.addEventListener("click", (event) => {
  const link = event.target.closest(`${FORM} [data-lanstage-undo]`);
  if (!link) return;
  event.preventDefault();
  undo(link.closest(FORM));
});
document.addEventListener("submit", (event) => {
  if (!event.target.matches(FORM)) return;
  event.preventDefault();
  save(event.target);
});

// On a phone the bar steps aside while the page scrolls and comes back when it stops.
let still;
addEventListener(
  "scroll",
  () => {
    const bar = document.querySelector("[data-lanstage-savebar]");
    if (!bar || !phone.matches) return;
    bar.classList.add("is-away");
    clearTimeout(still);
    still = setTimeout(() => bar.classList.remove("is-away"), 400);
  },
  { passive: true },
);

// The organiser is usually where the event is: this device's zone joins Suggested, after the
// saved one, when the list has it.
// A failure here must never leave the form unrefreshed (the save bar would show a false change).
try {
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (const select of document.querySelectorAll("select[data-lanstage-zones]")) {
    const suggested = select.querySelector('optgroup[label="Suggested"]');
    // An optgroup has no `options`: only the select does.
    const listed = [...select.querySelectorAll("option")].some(
      (o) => o.value === here,
    );
    if (
      !suggested ||
      !listed ||
      [...suggested.querySelectorAll("option")].some((o) => o.value === here)
    )
      continue;
    const option = document.createElement("option");
    option.value = here;
    option.textContent = `${here.replaceAll("_", " ").replaceAll("/", " / ")} (this device)`;
    suggested.append(option);
  }
} catch {
  // The suggestion is a nicety; the list works without it.
}

refresh();
