// The Games page's only script, and only to make things quicker: every control also works as a
// plain form. (1) Main games: drag a row onto another to move it there; the new order is sent as
// the list's own form. (2) Hot games: a change of a setting shows its last 24 hours at once, and
// the slider shows its value as it moves.
(() => {
  const list = document.querySelector("[data-gms-order]");
  const order = document.querySelector("form.gms-order");
  if (list && order) {
    let dragged = null;
    for (const row of list.querySelectorAll("[data-game]")) row.draggable = true;
    list.addEventListener("dragstart", (e) => {
      dragged = e.target.closest?.("[data-game]") ?? null;
      if (!dragged) return;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", dragged.dataset.game);
      dragged.classList.add("gms-drag");
    });
    list.addEventListener("dragend", () => {
      dragged?.classList.remove("gms-drag");
      for (const r of list.querySelectorAll(".gms-over")) r.classList.remove("gms-over");
      dragged = null;
    });
    list.addEventListener("dragover", (e) => {
      const over = e.target.closest?.("[data-game]");
      if (!dragged || !over || over === dragged) return;
      e.preventDefault();
      for (const r of list.querySelectorAll(".gms-over")) r.classList.remove("gms-over");
      over.classList.add("gms-over");
    });
    list.addEventListener("drop", (e) => {
      const over = e.target.closest?.("[data-game]");
      if (!dragged || !over || over === dragged) return;
      e.preventDefault();
      const rows = [...list.querySelectorAll("[data-game]")];
      const after = rows.indexOf(over) > rows.indexOf(dragged);
      over.insertAdjacentElement(after ? "afterend" : "beforebegin", dragged);
      order.elements.order.value = [...list.querySelectorAll("[data-game]")]
        .map((r) => r.dataset.game)
        .join(",");
      order.submit();
    });
  }

  const hot = document.querySelector("form[data-gms-preview]");
  if (hot) {
    const range = hot.querySelector("input[type=range]");
    const out = hot.querySelector("output");
    range?.addEventListener("input", () => {
      if (out) out.textContent = range.value;
    });
    const show = hot.querySelector("button[formmethod=get]");
    hot.addEventListener("change", (e) => {
      if (e.target.name === "surges" || !show) return;
      hot.requestSubmit(show);
    });
  }
})();
