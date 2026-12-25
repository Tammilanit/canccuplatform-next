// The mute sheet (frame 03 C): its button names the time the picked choice mutes for, "Mute for
// 1 hour". Without this script it keeps the default's words; the choice posted is what mutes.
const button = document.querySelector(
  'form[action$="/mute"] button[type="submit"]',
);
for (const choice of document.querySelectorAll(
  'input[name="for"][data-lanstage-says]',
))
  choice.addEventListener("change", () => {
    if (choice.checked && button) button.textContent = choice.dataset.lanstageSays;
  });
