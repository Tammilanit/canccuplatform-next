// The mute sheet (frame 03 C): its button names the time the picked choice mutes for, "Mute for
// 1 hour". Without this script it keeps the default's words; the choice posted is what mutes.
const button = document.querySelector(
  'form[action$="/mute"] button[type="submit"]',
);
const choices = document.querySelectorAll(
  'input[name="for"][data-lanstage-says]',
);
// A reload the browser restores checks another choice without a change event: read it on load,
// or the button names the default's time while the restored choice is posted.
const picked = Array.from(choices).find((choice) => choice.checked);
if (picked && button) button.textContent = picked.dataset.lanstageSays;
for (const choice of choices)
  choice.addEventListener("change", () => {
    if (choice.checked && button) button.textContent = choice.dataset.lanstageSays;
  });
