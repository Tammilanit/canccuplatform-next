// The bot's real Discord payloads drawn in one plain Discord-like frame, for a screenshot book
// (the step 6 book, #874): no AI, no Discord client. What the bot sent is what the fake Discord
// recorded in its tests (modules/bot/tests/book_dump.py); the frame around it (the channel, who
// used a command, a form's typed values) is the scene's label. Run it in the Playwright image of
// scripts/demo-screenshots, with playwright-core installed:
//   node scripts/discord-frame.mjs --dumps <dir> --out <dir> [--scenes <module>]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

/** The scene being drawn: its clock (`now`, ISO), its roles' and people's names (`roles`, `users`,
 * by id), labels of the frame. */
let shown = {};

/** Discord's `<t:…>`: `t` the time of day, `R` how long ago or until, in the scene's clock (UTC). */
function stamp(seconds, style, now) {
  const at = new Date(Number(seconds) * 1000);
  if (style !== "R" || !now) return at.toISOString().slice(11, 16);
  const min = Math.round((at - new Date(now)) / 60000);
  const n = Math.abs(min);
  const words =
    n >= 120
      ? `${Math.round(n / 60)} hours`
      : n === 1
        ? "1 minute"
        : `${n} minutes`;
  return min < 0 ? `${words} ago` : `in ${words}`;
}

/** Discord's markdown as far as the bot uses it: bold, mentions, times, links and line breaks. */
export const md = (text, scene = shown) =>
  esc(text)
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/&lt;t:(\d+)(?::([tR]))?&gt;/g, (_, s, style) =>
      stamp(s, style, scene.now),
    )
    .replace(
      /&lt;@&amp;(\d+)&gt;/g,
      (_, id) =>
        `<span class="mention">@${esc(scene.roles?.[id] ?? "role")}</span>`,
    )
    .replace(
      /&lt;@!?(\d+)&gt;/g,
      (_, id) =>
        `<span class="mention">@${esc(scene.users?.[id] ?? "someone")}</span>`,
    )
    .replace(/&lt;#\d+&gt;/g, '<span class="mention">#channel</span>')
    .replace(/(https?:\/\/[^\s<]+)/g, '<span class="link">$1</span>')
    .replace(/\n/g, "<br>");

const hex = (n) => `#${Number(n).toString(16).padStart(6, "0")}`;

function embed(e) {
  const color = e.color == null ? "#1e1f22" : hex(e.color);
  const fields = (e.fields ?? [])
    .map(
      (f) =>
        `<div class="field"><b>${md(f.name)}</b><div>${md(f.value)}</div></div>`,
    )
    .join("");
  return `<div class="embed" style="border-left-color:${color}">
    ${e.author ? `<div class="e-author">${esc(e.author.name)}</div>` : ""}
    ${e.title ? `<div class="e-title">${md(e.title)}</div>` : ""}
    ${e.description ? `<div class="e-desc">${md(e.description)}</div>` : ""}
    ${fields}
    ${e.footer ? `<div class="e-foot">${esc(e.footer.text)}</div>` : ""}</div>`;
}

const STYLES = {
  1: "primary",
  2: "secondary",
  3: "success",
  4: "danger",
  5: "link",
};
const control = (c) =>
  c.type === 2
    ? `<span class="btn ${STYLES[c.style] ?? "secondary"}${c.disabled ? " off" : ""}">` +
      `${esc(c.label)}${c.style === 5 ? ' <span class="ext">↗</span>' : ""}</span>`
    : `<span class="select">${esc(c.placeholder ?? "Choose")} ▾</span>`;
const rows = (list) =>
  (list ?? [])
    .map(
      (r) =>
        `<div class="row">${(r.components ?? []).map(control).join("")}</div>`,
    )
    .join("");

const usedLine = (who) =>
  who.used
    ? `<div class="used">↱ <b>${esc(who.used.by)}</b> used <span class="cmd">${esc(who.used.command)}</span></div>`
    : "";

/** One message as a person sees it; `who` is the frame's label, never the bot's payload. */
function message(body, who = {}) {
  const author = who.author ?? "Demo Bot";
  const bot = who.author === undefined;
  const used = usedLine(who);
  const tags = [
    who.pinned ? '<span class="tag">pinned</span>' : "",
    esc(who.time ?? ""),
  ];
  const reply = who.reply
    ? `<div class="used">↱ replying to <b>${esc(who.reply)}</b></div>`
    : "";
  return `<div class="msg">${used}${reply}<div class="line">
    <div class="avatar${bot ? " bot" : ""}">${esc(author.slice(0, 1))}</div><div class="body">
    <div class="head"><span class="name">${esc(author)}</span>${bot ? '<span class="app">APP</span>' : ""}<span class="time">${tags.join(" ")}</span></div>
    ${body.content ? `<div class="content">${md(body.content)}</div>` : ""}
    ${who.picture ? '<div class="picture"></div>' : ""}
    ${(body.embeds ?? []).map(embed).join("")}${rows(body.components)}
    ${who.private ? '<div class="only">◉ Only you can see this · <span class="link">Dismiss message</span></div>' : ""}
    </div></div></div>`;
}

/** A form (an answer of type 9) with what the person typed in it. */
function form(data, typed = {}) {
  const inputs = (data.components ?? []).flatMap((r) => r.components ?? []);
  const fields = inputs
    .map((i) => {
      const value = typed[i.custom_id] ?? i.value;
      const text = value
        ? esc(value)
        : `<span class="ph">${esc(i.placeholder ?? "")}</span>`;
      return `<label>${esc(i.label)}${i.required === false ? " (optional)" : ""}</label>
        <div class="input${i.style === 2 ? " tall" : ""}">${text}</div>`;
    })
    .join("");
  return `<div class="form"><div class="f-title">${esc(data.title)}</div>${fields}
    <div class="f-buttons"><span class="btn plain">Cancel</span><span class="btn primary">Submit</span></div></div>`;
}

/** The recorded payloads of one test, read as a person sees them. */
export class Dump {
  constructor(json) {
    this.json = json;
    // The answers' `token` is the interaction's id (the fake's interaction_answers).
    const seen = [];
    for (const a of json.answers)
      if (!seen.includes(a.token)) seen.push(a.token);
    this.tokens = seen;
  }
  /** The `n`th interaction's answer as shown: its edit `at` (default the last), else the answer. */
  answer(n, at = -1) {
    const id = this.tokens.at(n);
    if (id === undefined) throw new Error(`no interaction ${n}`);
    const answers = this.json.answers.filter((a) => a.token === id);
    // An answer is recorded by the interaction's id, its edits by its token: the callback's path
    // holds both.
    const callback = this.json.requests.find((r) =>
      r.path.startsWith(`/interactions/${id}/`),
    );
    const token = callback?.path.split("/")[3];
    const edits = this.json.edits.filter((e) => e.token === token);
    const first = answers[0].body.data ?? {};
    const edit = edits.length ? edits.at(at) : undefined;
    if (edits.length && !edit)
      throw new Error(`interaction ${n} has no edit ${at}`);
    // A data-less answer (type 6, "edit later") with no edit after it has nothing to draw.
    const body = edit ? edit.body : answers.at(-1).body.data;
    if (!body) throw new Error(`interaction ${n} has no answer to show`);
    return { body, private: ((first.flags ?? body.flags ?? 0) & 64) !== 0 };
  }
  /** The `n`th form the bot opened. */
  form(n = 0) {
    const forms = this.json.answers.filter((a) => a.body.type === 9);
    if (!forms[n]) throw new Error(`no form ${n}`);
    return forms[n].body.data;
  }
  /**
   * Every version of the messages posted or edited in a channel, in order; `edit` is false for a
   * new message. A PATCH carries only what it changes (the fake merges it into the message), so
   * each version is its message's merged state, kept per message id.
   */
  versions(channel) {
    const ids = Object.entries(this.json.channels)
      .filter(([, c]) => c.name === channel || (channel === "dm" && c.dm_to))
      .map(([id]) => id);
    const out = [];
    for (const id of ids) {
      const calls = this.json.requests.filter(
        (r) =>
          ["POST", "PATCH"].includes(r.method) &&
          r.status < 300 &&
          new RegExp(`^/channels/${id}/messages(/\\d+)?$`).test(r.path),
      );
      // The record keeps no POST's answer, so a post's message id is the channel's message in the
      // same place (the fake keeps them in post order). A deleted one would shift them: refuse.
      const kept = this.json.channels[id].messages.map((m) => m.id);
      const posts = calls.filter((r) => r.method === "POST");
      if (posts.length !== kept.length)
        throw new Error(
          `${channel}: ${posts.length} messages posted, ${kept.length} kept; cannot tell them apart`,
        );
      const state = new Map();
      for (const r of calls) {
        const edit = r.method === "PATCH";
        const msg = edit ? r.path.split("/").at(-1) : kept[posts.indexOf(r)];
        const body = { ...state.get(msg), ...r.body };
        state.set(msg, body);
        out.push({ at: this.json.requests.indexOf(r), body, edit });
      }
    }
    return out
      .sort((a, b) => a.at - b.at)
      .map(({ body, edit }) => ({ body, edit }));
  }
}

const STYLE = await readFile(
  new URL("./discord-frame.css", import.meta.url),
  "utf8",
);

/** A scene's page: its channel's name over the steps the scene draws. */
export function page(scene, dumps) {
  shown = scene;
  const parts = scene
    .steps(dumps)
    .map((s) =>
      s.form ? usedLine(s) + form(s.form, s.typed) : message(s.body, s),
    );
  return `<!doctype html><meta charset="utf-8"><style>${STYLE}</style>
    <div class="frame" style="width:${scene.width ?? 720}px"><div class="channel">${esc(scene.channel)}</div>${parts.join("")}</div>`;
}

async function main() {
  const { values } = parseArgs({
    options: {
      dumps: { type: "string" },
      out: { type: "string" },
      scenes: { type: "string" },
    },
  });
  if (!values.dumps || !values.out) {
    console.error(
      "usage: discord-frame.mjs --dumps <dir> --out <dir> [--scenes <module>]",
    );
    process.exit(2);
  }
  // A given path is the caller's, so it resolves from the working directory as --dumps and --out
  // do; only the default sits beside this script.
  const scenes = values.scenes
    ? pathToFileURL(resolve(values.scenes))
    : new URL("./discord-frame-step6.mjs", import.meta.url);
  const { SCENES } = await import(scenes);
  const cache = new Map();
  const dumps = (test) => {
    if (!cache.has(test))
      cache.set(test, readFile(join(values.dumps, `${test}.json`), "utf8"));
    return cache.get(test);
  };
  const loaded = {};
  for (const test of new Set(SCENES.flatMap((s) => s.tests)))
    loaded[test] = new Dump(JSON.parse(await dumps(test)));
  await mkdir(values.out, { recursive: true });
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch();
  for (const scene of SCENES) {
    const html = page(scene, loaded);
    await writeFile(join(values.out, `${scene.name}.html`), html);
    const tab = await browser.newPage({
      viewport: { width: scene.width ?? 720, height: 200 },
    });
    await tab.setContent(html);
    await tab
      .locator(".frame")
      .screenshot({ path: resolve(values.out, `${scene.name}.png`) });
    await tab.close();
    console.log(`${scene.name}.png`);
  }
  await browser.close();
}

// Node runs a script from its real path, so compare with that as a URL: a checkout path with a
// space, or a link, would otherwise never match, and the script would exit 0 drawing nothing.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
)
  await main();
