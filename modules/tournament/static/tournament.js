// The tournament pages' only script, and only to make things quicker: every control also works as
// a plain form. (1) The team maker: drag a player onto another to swap them, onto a team (or the
// leftovers) to move them. (2) A photo tile sends its form once a file is chosen, and the footage
// page shows the players of the session once it is picked. (3) The match
// length slider shows its value.
(() => {
  // A fresh idempotency key for each drop: the page's own key would make a second drag a repeat.
  const key = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");

  const maker = document.querySelector("[data-maker]");
  const drop = maker?.querySelector("form.trn-drop");
  if (maker && drop) {
    const set = (name, value) => {
      drop.elements[name].value = value;
    };
    const send = (fields) => {
      for (const n of ["op", "entrant", "team", "swap_a", "swap_b"]) set(n, fields[n] ?? "");
      set("idempotency_key", key());
      drop.submit();
    };
    let dragged = null;
    maker.addEventListener("dragstart", (e) => {
      const row = e.target.closest?.("[data-player]");
      if (!row) return;
      dragged = row.dataset.player;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", dragged);
      row.classList.add("trn-member--drag");
    });
    maker.addEventListener("dragend", (e) => {
      e.target.closest?.("[data-player]")?.classList.remove("trn-member--drag");
      for (const t of maker.querySelectorAll(".trn-over")) t.classList.remove("trn-over");
      dragged = null;
    });
    maker.addEventListener("dragover", (e) => {
      if (dragged === null || !e.target.closest("[data-player], [data-team]")) return;
      e.preventDefault();
      for (const t of maker.querySelectorAll(".trn-over")) t.classList.remove("trn-over");
      (e.target.closest("[data-player]") ?? e.target.closest("[data-team]")).classList.add(
        "trn-over",
      );
    });
    maker.addEventListener("drop", (e) => {
      if (dragged === null) return;
      e.preventDefault();
      const onPlayer = e.target.closest("[data-player]");
      const onTeam = e.target.closest("[data-team]");
      if (onPlayer && onPlayer.dataset.player !== dragged)
        send({ op: "swap", swap_a: dragged, swap_b: onPlayer.dataset.player });
      else if (onTeam) send({ op: "place", entrant: dragged, team: onTeam.dataset.team });
    });
  }

  for (const input of document.querySelectorAll(
    "form[data-autosubmit] input[type=file], form[data-autosubmit] select",
  ))
    input.addEventListener("change", () => input.form?.requestSubmit());
  for (const b of document.querySelectorAll("[data-js-hide]")) b.hidden = true;

  // A game's art that does not load is a clean placeholder, never a broken-image icon.
  for (const img of document.querySelectorAll("img.trn-art__img")) {
    const miss = () => {
      img.hidden = true;
      const none = img.parentElement?.querySelector(".trn-art__none");
      if (none) none.hidden = false;
      const label = img.parentElement?.querySelector("[data-art-label]");
      if (label) label.textContent = "Art does not load";
    };
    img.addEventListener("error", miss);
    if (img.complete && img.naturalWidth === 0) miss();
  }

  for (const range of document.querySelectorAll("input[type=range][data-out]")) {
    const out = document.getElementById(range.dataset.out);
    const show = () => {
      if (out) out.textContent = `${range.value} min`;
    };
    range.addEventListener("input", show);
    show();
  }
})();
