// "Alerts on until …" (plan-stack-health B): the date field shows the day the picked chip ends,
// and a day typed in picks the chip that ends then, or none. Without this script the server still
// takes a picked chip over the day the field was drawn with (stack_pages.until_choice).
const day = document.querySelector('input[name="alerts_until_day"]');
const chips = document.querySelectorAll('input[name="alerts_until"]');
if (day) {
  for (const chip of chips)
    chip.addEventListener("change", () => {
      if (chip.checked) day.value = chip.value;
    });
  day.addEventListener("input", () => {
    for (const chip of chips) chip.checked = chip.value === day.value;
  });
}
