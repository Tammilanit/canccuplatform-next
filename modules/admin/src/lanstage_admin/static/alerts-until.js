// "Alerts on until …" (plan-stack-health B): the date field shows the day the picked chip ends,
// and a day typed in picks the chip that ends then, or none. Without this script the server still
// takes a picked chip over the day the field was drawn with (stack_pages.until_choice).
// The field reads the day in the product's words, "Tue 17 Nov, end of day" (#1591): the words lie
// over the browser's own date field, which stays the control (clicked, it opens its picker).
// Without the script the plain date field shows.
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = document.querySelector('input[name="alerts_until_day"]');
const chips = document.querySelectorAll('input[name="alerts_until"]');
const field = day?.closest(".lanstage-day-pick");
const words = field?.querySelector("[data-lanstage-day-shown]");

// The day is a calendar day: read and written in UTC, so no zone moves it.
function said(iso) {
  const at = new Date(`${iso}T00:00:00Z`);
  if (!iso || Number.isNaN(at.getTime())) return "Pick a day";
  return `${DAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}, end of day`;
}

function show() {
  if (words) words.textContent = said(day.value);
}

if (day) {
  if (field && words) {
    field.classList.add("lanstage-day-pick--on");
    field.querySelector(".lanstage-day-pick__shown").hidden = false;
    // A reload the browser restores brings back another day without an event: the words were drawn
    // for the default day, so read the field's own.
    show();
    day.addEventListener("click", () => {
      try {
        day.showPicker?.();
      } catch {
        // Some browsers refuse it outside a direct click; their own field still opens.
      }
    });
  }
  for (const chip of chips)
    chip.addEventListener("change", () => {
      if (chip.checked) day.value = chip.value;
      show();
    });
  day.addEventListener("input", () => {
    for (const chip of chips) chip.checked = chip.value === day.value;
    show();
  });
}
