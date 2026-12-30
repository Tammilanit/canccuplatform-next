// Runs the Discord page's discord.js against a stand-in page (test_discord_js.py): the JSON body
// its fields build, how an answer's error becomes ?error=<code>, the `made` names, and a done
// page that differs only by its #fragment reloading instead of staying; and the changes' controls,
// inert in the page as served (a disabled fieldset, for a browser without script), opened.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const [script] = process.argv.slice(2);
const page = new EventTarget();
const inert = [{ disabled: true }, { disabled: true }];
page.querySelectorAll = (sel) => (sel === "form[data-bot-api] > fieldset[disabled]" ? inert : []);
globalThis.document = page;
const nav = { assigned: [], reloads: 0 };
globalThis.location = {
  href: "http://a.example.test/bot/channels?done=x#p-crew",
  pathname: "/bot/channels",
  search: "?done=x",
  assign: (to) => nav.assigned.push(to),
  reload: () => {
    nav.reloads += 1;
  },
};
let answer = async () => ({ ok: true, status: 200, json: async () => ({}) });
const sent = [];
globalThis.fetch = async (url, init) => {
  sent.push({ url, init });
  return answer();
};
await import(pathToFileURL(script).href);
assert.deepEqual(inert, [{ disabled: false }, { disabled: false }]);

const field = (name, value, data = {}, checked = false) => ({ name, value, dataset: data, checked });
function form(data, fields) {
  return {
    dataset: { botApi: "/api/bot/x", botMethod: "PUT", botDone: "/bot/", ...data },
    querySelectorAll: (sel) => (sel === "button" ? [] : fields),
    closest: () => null,
  };
}
async function submit(f) {
  const event = new Event("submit", { cancelable: true });
  Object.defineProperty(event, "target", { value: { closest: () => f } });
  page.dispatchEvent(event);
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 0));
  return event;
}
const reset = () => {
  sent.length = 0;
  nav.assigned.length = 0;
  nav.reloads = 0;
};

// The body: an empty text left out, a number, a null choice, a switch, a list.
const event = await submit(
  form({}, [
    field("bot_token", ""),
    field("revision", "3", { botInt: "" }),
    field("target_id", "", { botNull: "" }),
    field("", "", { botFlag: "bot.presence" }, true),
    field("purposes", "crew", { botList: "" }),
    field("purposes", "food", { botList: "" }),
    field("mode", "own"),
  ]),
);
assert.ok(event.defaultPrevented);
assert.equal(sent[0].init.method, "PUT");
assert.equal(sent[0].init.headers["content-type"], "application/json");
assert.deepEqual(JSON.parse(sent[0].init.body), {
  revision: 3,
  target_id: null,
  flags: { "bot.presence": true },
  purposes: ["crew", "food"],
  mode: "own",
});
assert.deepEqual(nav.assigned, ["http://a.example.test/bot/"]);

// No fields: no body and no content type.
reset();
await submit(form({ botMethod: "DELETE" }, []));
assert.equal(sent[0].init.body, undefined);
assert.equal(sent[0].init.headers["content-type"], undefined);

// Errors: the API's own code, a 5xx without one, a 4xx without one, no answer at all.
const cases = [
  [async () => ({ ok: false, status: 409, json: async () => ({ error: { code: "guild_bound" } }) }), "guild_bound"],
  [async () => ({ ok: false, status: 502, json: async () => { throw new Error("html"); } }), "unreachable"],
  [async () => ({ ok: false, status: 400, json: async () => ({}) }), "refused"],
  [async () => { throw new TypeError("offline"); }, "unreachable"],
];
for (const [reply, code] of cases) {
  reset();
  answer = reply;
  await submit(form({}, []));
  assert.deepEqual(nav.assigned, [`http://a.example.test/bot/channels?error=${code}#p-crew`]);
}

// The bind's answer opens Discord's page; a non-http one is not followed.
reset();
answer = async () => ({ ok: true, status: 200, json: async () => ({ authorize_url: "https://discord.test/oauth2/authorize?x=1" }) });
await submit(form({}, []));
assert.deepEqual(nav.assigned, ["https://discord.test/oauth2/authorize?x=1"]);
reset();
answer = async () => ({ ok: true, status: 200, json: async () => ({ authorize_url: "javascript:alert(1)" }) });
await submit(form({}, []));
assert.deepEqual(nav.assigned, ["http://a.example.test/bot/"]);

// What create-missing made goes to the done page as `made`.
reset();
answer = async () => ({ ok: true, status: 200, json: async () => ({ created: ["crew", "crew_role"] }) });
await submit(form({ botMade: "", botDone: "/bot/channels?setup=1" }, []));
assert.deepEqual(nav.assigned, ["http://a.example.test/bot/channels?setup=1&made=crew%2Ccrew_role"]);

// A done page that is this page but for its #fragment reloads.
reset();
answer = async () => ({ ok: true, status: 200, json: async () => ({}) });
await submit(form({ botDone: "/bot/channels?done=x#p-food" }, []));
assert.deepEqual([nav.assigned, nav.reloads], [[], 1]);

// A change that can be taken back (#1603) is handed to the shell's undo bar: nothing goes out
// until the bar sends it, with keepalive when the page is left.
reset();
const offered = [];
globalThis.window = { lanstageUndo: { offer: (o) => offered.push(o) } };
await submit(form({ botUndo: "Statistics counted from now", botMethod: "POST" }, []));
assert.deepEqual([sent.length, offered.length, offered[0].text], [0, 1, "Statistics counted from now"]);
await offered[0].send(true);
assert.deepEqual([sent[0].init.method, sent[0].init.keepalive], ["POST", true]);

// The Finals tab (#1721): a switch as true or false; a failed test says its step.
delete globalThis.window;
reset();
answer = async () => ({ ok: true, status: 200, json: async () => ({}) });
await submit(form({}, [field("show", "on", { botBool: "" }, false), field("round_minutes", "5", { botInt: "" })]));
assert.deepEqual(JSON.parse(sent[0].init.body), { show: false, round_minutes: 5 });
reset();
answer = async () => ({
  ok: false,
  status: 422,
  json: async () => ({ error: { code: "finals_test_failed", test: { step: "auth", code: "unauthorized" } } }),
});
await submit(form({}, []));
assert.deepEqual(nav.assigned, ["http://a.example.test/bot/channels?error=finals_test_failed.auth#p-crew"]);

// A stepper's Less and More step the input it names.
const input = { steps: [], stepUp() { this.steps.push(1); }, stepDown() { this.steps.push(-1); } };
page.getElementById = (id) => (id === "finals-round_minutes" ? input : null);
for (const n of ["1", "-1"]) {
  const click = new Event("click");
  const button = { dataset: { lanstageStep: n, lanstageFor: "finals-round_minutes" } };
  Object.defineProperty(click, "target", { value: { closest: () => button } });
  page.dispatchEvent(click);
}
assert.deepEqual(input.steps, [1, -1]);
console.log("ok");
