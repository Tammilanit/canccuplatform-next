// The organiser menu's find field (#1605; step 14 plan, L10 B): a page or a setting by its name.
// Every organiser shell loads it from admin (packages/ui shell.ts, lanstage_kit.ui). Admin's find
// (`GET /api/admin/find`, contracts/admin.md) answers from the menu and the declared settings,
// with only what the person may open, so this script knows no page and no right: it asks as the
// field is typed, lists the answer in place of the menu's pages, and says so when nothing is found,
// leaving the pages in view. `/` moves to the field (opening More on a phone); the arrows pick a
// result and Enter opens it, the first when none is picked.
(() => {
  const field = document.querySelector(".lanstage-find__input");
  if (field === null || field.dataset.lanstageFind !== undefined) return;
  field.dataset.lanstageFind = "";
  const list = document.getElementById("lanstage-find-list");
  const none = field.closest(".lanstage-find").querySelector(".lanstage-find__none");
  const menu = field.closest(".lanstage-menu");
  // A pause in typing before asking, so a word typed fast is one request.
  const WAIT_MS = 120;
  let timer;
  // Each request's number: an answer to an older one, or one after the field was emptied, is
  // dropped, so what shows is always the answer to what the field says.
  let asked = 0;
  let picked = -1;

  function close() {
    list.hidden = true;
    list.replaceChildren();
    none.hidden = true;
    none.textContent = "";
    picked = -1;
    field.setAttribute("aria-expanded", "false");
    field.removeAttribute("aria-activedescendant");
  }

  function row(result, i) {
    const li = document.createElement("li");
    li.id = `lanstage-find-${i}`;
    li.className = "lanstage-find__item";
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", "false");
    const a = document.createElement("a");
    a.href = result.href;
    a.tabIndex = -1;
    const label = document.createElement("span");
    label.className = "lanstage-find__label";
    label.textContent = result.label;
    const where = document.createElement("span");
    where.className = "lanstage-find__where";
    where.textContent = result.where;
    a.append(label, where);
    li.append(a);
    return li;
  }

  function show(results, q) {
    close();
    if (results.length === 0) {
      none.textContent = `Nothing found for “${q}”. Pick from the menu below.`;
      none.hidden = false;
      return;
    }
    list.append(...results.map(row));
    list.hidden = false;
    field.setAttribute("aria-expanded", "true");
  }

  function pick(i) {
    const rows = list.querySelectorAll("li");
    if (rows.length === 0) return;
    picked = (i + rows.length) % rows.length;
    rows.forEach((li, n) => li.setAttribute("aria-selected", String(n === picked)));
    field.setAttribute("aria-activedescendant", rows[picked].id);
    rows[picked].scrollIntoView({ block: "nearest" });
  }

  async function ask(q) {
    const n = ++asked;
    try {
      const r = await fetch(`/api/admin/find?q=${encodeURIComponent(q)}`, {
        credentials: "same-origin",
        headers: { accept: "application/json" },
      });
      const body = r.ok ? await r.json() : null;
      if (n !== asked) return;
      // A refusal or a failure lists nothing and keeps the menu: there is nothing to say.
      if (body === null || !Array.isArray(body.results)) close();
      else show(body.results, q);
    } catch {
      if (n === asked) close();
    }
  }

  field.addEventListener("input", () => {
    clearTimeout(timer);
    const q = field.value.trim();
    if (q === "") {
      asked++;
      close();
      return;
    }
    timer = setTimeout(() => void ask(q), WAIT_MS);
  });

  field.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      // From none picked, down picks the first and up the last.
      if (e.key === "ArrowDown") pick(picked + 1);
      else pick(picked < 0 ? -1 : picked - 1);
    } else if (e.key === "Enter") {
      const rows = list.querySelectorAll("li a");
      const a = rows[picked < 0 ? 0 : picked];
      if (a === undefined) return;
      e.preventDefault();
      window.location.assign(a.href);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const at = e.target;
    if (at instanceof Element && (at.closest("input, textarea, select") || at.isContentEditable))
      return;
    e.preventDefault();
    // On a phone the menu is More's closed sheet: open it, so the field can take the focus.
    if (menu !== null && !field.checkVisibility() && typeof menu.showPopover === "function")
      menu.showPopover();
    field.focus();
  });
})();
