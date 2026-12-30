// The Discord page's changes (#765): each form names the contract's API path and method
// (data-bot-api, data-bot-method) and the page to show after (data-bot-done). Its fields become
// the JSON body: an empty text is left out (a credential that stays as stored), data-bot-int is a
// number, data-bot-null an empty choice as null, data-bot-flag a switch as {flags: {name: on}},
// data-bot-list a value in a list of that name, data-bot-bool a checkbox as true or false. With data-bot-made, the answer's `created` names
// go to `done` as `made` (the catalogue's names; the page says what they mean).
// The page then opens `done`, or itself with ?error=<code>; the server says either in words, so
// no text from an answer reaches the page. A bind's answer is Discord's install page, opened.
const FORM = "form[data-bot-api]";
// The page serves each change's controls in a disabled fieldset, so a browser without script
// shows none live that would do nothing (#1353); with script they work.
for (const fields of document.querySelectorAll(`${FORM} > fieldset[disabled]`)) {
  fields.disabled = false;
}

function bodyOf(form) {
  const body = {};
  for (const el of form.querySelectorAll("input, select")) {
    if ("botFlag" in el.dataset) {
      body.flags = { ...body.flags, [el.dataset.botFlag]: el.checked };
    } else if (!el.name) {
      continue;
    } else if ("botBool" in el.dataset) {
      body[el.name] = el.checked;
    } else if ("botInt" in el.dataset) {
      body[el.name] = Number.parseInt(el.value, 10);
    } else if ("botList" in el.dataset) {
      body[el.name] = [...(body[el.name] ?? []), el.value];
    } else if ("botNull" in el.dataset) {
      body[el.name] = el.value || null;
    } else if (el.value) {
      body[el.name] = el.value;
    }
  }
  return body;
}

function withError(code) {
  const url = new URL(location.href);
  url.searchParams.delete("done");
  url.searchParams.delete("bind");
  url.searchParams.set("error", code);
  return url.pathname + url.search + url.hash;
}

// A target that differs from this page only by its #fragment is no navigation: the browser
// would stay, and the page would stay as it was, its buttons disabled. Reload it instead.
function open(target) {
  const to = new URL(target, location.href);
  if (to.pathname === location.pathname && to.search === location.search) {
    location.reload();
  } else {
    location.assign(to.href);
  }
}

async function send(form, keepalive = false) {
  const method = form.dataset.botMethod;
  const body = bodyOf(form);
  const init = { method, keepalive, headers: { accept: "application/json" } };
  if (Object.keys(body).length) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(form.dataset.botApi, init);
  } catch {
    open(withError("unreachable"));
    return;
  }
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) {
    // The API's own error code wins, 5xx included; a 5xx without one is Caddy's, for a part
    // that is down, and to the organiser that is no answer.
    const code = answer?.error?.code || (res.status >= 500 ? "unreachable" : "refused");
    // A failed test says its step (the Finals tab: a wrong key is not a wrong address).
    const step = answer?.error?.test?.step;
    open(withError(typeof step === "string" ? `${code}.${step}` : code));
    return;
  }
  // The bind's answer: Discord's install page, beside the API the module is set up with.
  const next = answer?.authorize_url;
  if (typeof next === "string" && /^https?:\/\//.test(next)) {
    location.assign(next);
    return;
  }
  const done = new URL(form.dataset.botDone, location.href);
  if ("botMade" in form.dataset && Array.isArray(answer?.created)) {
    done.searchParams.set("made", answer.created.join(","));
  }
  open(done.pathname + done.search + done.hash);
}

document.addEventListener("submit", (event) => {
  const form = event.target.closest(FORM);
  if (!form) return;
  event.preventDefault();
  // An in-page question (data-lanstage-ask) is asked by the shell's undo.js before this runs. A
  // change that can be taken back waits 10 s there with Undo, then goes out (#1603).
  if ("botUndo" in form.dataset && window.lanstageUndo) {
    window.lanstageUndo.offer({ text: form.dataset.botUndo, send: (keepalive) => send(form, keepalive) });
    return;
  }
  for (const b of form.querySelectorAll("button")) b.disabled = true;
  send(form);
});

// A switch is its own change: turning it sends it.
document.addEventListener("change", (event) => {
  if (!("botAutosubmit" in event.target.dataset)) return;
  event.target.closest(FORM)?.requestSubmit();
});

// A stepper's Less and More: the browser's own steps, inside the input's bounds.
document.addEventListener("click", (event) => {
  const step = event.target.closest("[data-lanstage-step]");
  const input = step && document.getElementById(step.dataset.lanstageFor);
  if (!input) return;
  if (Number(step.dataset.lanstageStep) < 0) input.stepDown();
  else input.stepUp();
});
