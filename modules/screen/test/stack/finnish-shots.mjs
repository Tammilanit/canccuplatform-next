// The screens in Finnish (#1606): admin's `language` set to Finnish and the demo event made Finnish
// (scripts/demo-screenshots-finnish-event.mjs), then the views of finnish-views.mjs taken again as
// the English run takes them, each shot named `<view>-fi` and its page checked to say
// `<html lang="fi">`. A handed state's own texts are the fixtures' English copies of what the
// server says: they are said again from Screen's catalog (`sayFinnish`), as the server says them
// in a Finnish event, so the shot shows the Finnish the hall would see. Both put back afterwards.
import EN from "../../src/i18n/en.json" with { type: "json" };
import FI from "../../src/i18n/fi.json" with { type: "json" };
import {
  asFinnishEvent,
  FINNISH as DEMO_FINNISH,
} from "../../../../scripts/demo-screenshots-finnish-event.mjs";
import { expect } from "./client.mjs";
import { FINNISH_VIEWS, finnishName } from "./finnish-views.mjs";

/** A plural's forms by name (`one`, `other`, `=3`), each its text: `one {…} =3 {…} other {…}`. */
function formsOf(body) {
  const forms = {};
  const at = /\s*(=\d+|one|other)\s*\{/y;
  for (let m = at.exec(body); m; m = at.exec(body)) {
    let depth = 1;
    let j = at.lastIndex;
    for (; j < body.length && depth > 0; j++) depth += body[j] === "{" ? 1 : body[j] === "}" ? -1 : 0; // prettier-ignore
    forms[m[1]] = body.slice(at.lastIndex, j - 1);
    at.lastIndex = j;
  }
  return forms;
}

/** A catalog text's parts: text, `{name}`, or `{name, plural, …}` with its forms. */
function parts(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "{") {
      const j = text.indexOf("{", i);
      out.push({ text: text.slice(i, j < 0 ? undefined : j) });
      i = j < 0 ? text.length : j;
      continue;
    }
    let depth = 0;
    let j = i;
    for (; j < text.length; j++) {
      if (text[j] === "{") depth++;
      if (text[j] === "}" && --depth === 0) break;
    }
    const inner = text.slice(i + 1, j);
    const m = /^(\w+), plural,(.*)$/s.exec(inner);
    out.push(m ? { name: m[1], forms: formsOf(m[2]) } : { name: inner.trim() });
    i = j + 1;
  }
  return out;
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One text as a whole-string pattern, and which group holds each field. */
function pattern(en) {
  const groups = [];
  let source = "";
  for (const p of parts(en)) {
    if (p.text !== undefined) source += escape(p.text);
    else if (p.forms === undefined) {
      groups.push([p.name]);
      // A field never spans " · ": a joined text is said part by part (sayText).
      source += "((?:(?! · ).)+?)";
    } else {
      // Each form has its own number group; the field is whichever matched. A form for one
      // number ("=1 {yksi erä}") has none: its group is that number, said as a text.
      const form = ([k, f]) =>
        k.startsWith("=")
          ? (groups.push([p.name, k.slice(1)]), `(${escape(f.replace("#", k.slice(1)))})`)
          : escape(f).replace("#", () => (groups.push([p.name]), "(\\d+)"));
      source += `(?:${Object.entries(p.forms).map(form).join("|")})`;
    }
  }
  return { re: new RegExp(`^${source}$`), groups };
}

/** A field as the Finnish catalog writes it: `18.30`, not `18:30`; `4.`, not `4th`. */
const finnishValue = (v) =>
  v.replace(/^(\d{1,2}):(\d{2})$/, "$1.$2").replace(/^(\d+)(?:st|nd|rd|th)$/, "$1.");

function fill(fi, values) {
  return parts(fi)
    .map((p) => {
      if (p.text !== undefined) return p.text;
      const v = values[p.name] ?? "";
      // A name inside a text ("after Demo Game Warm-up") as the Finnish event has it.
      if (p.forms === undefined) return finnishValue(DEMO_FINNISH.get(v) ?? v);
      const f = p.forms[`=${v}`] ?? (Number(v) === 1 ? p.forms.one : undefined) ?? p.forms.other;
      return (f ?? "").replace("#", v);
    })
    .join("");
}

// A plural form's words count too: "+3 cup points" is all plural, and its number pins it down.
const ownLetters = (en) => (parts(en).map((p) => p.text ?? p.forms?.other ?? "").join("").match(/\p{L}/gu) ?? []).length; // prettier-ignore

// A text with fewer letters of its own than this ("{head} and {tail}") would also match a name.
const OWN_LETTERS = 4;
const PHRASES = Object.entries(EN)
  .filter(([key, en]) => key in FI && FI[key] !== en)
  .filter(([, en]) => ownLetters(en) >= OWN_LETTERS)
  .map(([key, en]) => ({ ...pattern(en), fi: FI[key], own: ownLetters(en) }))
  // The most specific first: "Order closes at" before "Order {seq}".
  .sort((a, b) => b.own - a.own);

function sayText(text) {
  // The demo event's own words as the Finnish event has them (demo-screenshots-finnish-event.mjs).
  if (DEMO_FINNISH.has(text)) return DEMO_FINNISH.get(text);
  // A time alone (a peak's, an axis label) as a Finnish event writes it.
  if (/^\d{1,2}:\d{2}$/.test(text)) return finnishValue(text);
  // A player's cup standing, "3rd · 13 pts" (the heat's "cup 3rd · 13 pts"), and a points rule's
  // "1st +3": their catalog texts are (nearly) all fields (OWN_LETTERS), so they are said here.
  const standing = /^(cup )?(\d+(?:st|nd|rd|th)) · (\d+) pts?$/.exec(text);
  const key = standing?.[1] ? "tourney.now.standing" : "tourney.standing";
  if (standing) return fill(FI[key], { place: standing[2], n: standing[3] });
  if (/^\d+(?:st|nd|rd|th) \+?\d+$/.test(text)) return text.replace(/^(\d+)\D+ /, "$1. ");
  for (const { re, groups, fi } of PHRASES) {
    const m = re.exec(text);
    if (!m) continue;
    const values = {};
    groups.forEach(([name, number], i) => m[i + 1] !== undefined && (values[name] ??= number ?? m[i + 1])); // prettier-ignore
    return fill(fi, values);
  }
  // A place first, alone or before a name ("1st", "2nd Nova"), as Finnish writes it: "1.".
  if (!text.includes(" · ") && /^\d+(?:st|nd|rd|th)(?: |$)/.test(text))
    return text.replace(/^(\d+)(?:st|nd|rd|th)/, "$1.");
  // "Online · 24 h": a text joined from several, each said as it is.
  return text.includes(" · ") ? text.split(" · ").map(sayText).join(" · ") : text;
}

/** `state` with every text the catalog says in English said in Finnish; the rest as it is. */
export function sayFinnish(state) {
  if (typeof state === "string") return sayText(state);
  if (Array.isArray(state)) return state.map(sayFinnish);
  if (state === null || typeof state !== "object") return state;
  // The layout says nothing on the screen, and its aspect "9:16" would read as a time.
  return Object.fromEntries(Object.entries(state).map(([k, v]) => [k, k === "layout" ? v : sayFinnish(v)])); // prettier-ignore
}

/**
 * Ambient's state without the crew message the Finnish event posts, so the Finnish twin draws the
 * rail its English one does: the run of show. Moments' announcement reaches a region as its claim
 * (`template: "announcement"`) or as an entry of its pool; the ticker keeps its line. That card in
 * Ambient's short rail is a layout's own matter, in either language (#1615), not the language's.
 */
export function withoutCrewMessage(state) {
  const quiet = (r) => {
    const keep = r.widgets.map((w, i) => [w, i]).filter(([w]) => w.widget !== "announcement");
    const at = new Map(keep.map(([, i], k) => [i, k]));
    const out = { ...r, widgets: keep.map(([w]) => w) };
    if (r.claim?.template === "announcement") out.claim = null;
    if (r.order !== undefined) out.order = r.order.filter((i) => at.has(i)).map((i) => at.get(i));
    return out;
  };
  return { ...state, regions: state.regions.map((r) => (r.role === "ticker" ? r : quiet(r))) };
}

/** How the English run names, hands and checks its shots. */
export const ENGLISH = { name: (n) => n, hand: (change) => change, check: async () => undefined };

/** The Finnish pass's: `-fi` names, handed states said in Finnish, the page in Finnish. */
export const FINNISH = {
  name: finnishName,
  hand: (change) => Object.assign((s) => sayFinnish(change(s)), { serve: change.serve }),
  async check(page) {
    const lang = await page.evaluate(() => document.documentElement.lang);
    if (lang !== "fi") throw new Error(`the page says <html lang="${lang}">, not fi`);
  },
};

async function language(demo, lang) {
  const now = expect(await demo.call("GET", "/api/admin/settings/admin"), 200, "admin's settings").body; // prettier-ignore
  const body = {
    settings_version: now.settings_version,
    values: { ...now.values, language: lang },
  };
  expect(
    await demo.call("PUT", "/api/admin/settings/admin", { body }),
    200,
    `the language ${lang}`,
  );
  // Screen recomposes on admin's change; its page says the language once it has it.
  for (const until = Date.now() + 30_000; Date.now() < until;) {
    const page = await demo.call("GET", "/screen/", { cookie: "" });
    if (String(page.body).includes(`<html lang="${lang}"`)) return now.values.language ?? "en";
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Screen's page did not turn to ${lang} within 30 s`);
}

/**
 * The Finnish views a run chose (`wanted`, by shot name), each through `takes[how]` under `attempt`
 * while `speak` holds FINNISH; nothing changed when it chose none.
 */
export async function finnishPass({ demo, attempt, wanted, speak, publishTheme, nameOf, takes }) {
  const views = FINNISH_VIEWS.filter(([t, v, size]) => wanted(finnishName(nameOf(t, v, size))));
  if (views.length === 0) return;
  const before = await language(demo, "fi");
  try {
    await asFinnishEvent(demo, async () => {
      speak(FINNISH);
      try {
        let published;
        for (const [theme, view, size, how, layout] of views) {
          if (theme !== published) await publishTheme(demo, (published = theme));
          await attempt(nameOf(theme, view, size), () => takes[how](theme, view, size, layout));
        }
      } finally {
        speak(ENGLISH);
      }
    });
  } finally {
    await language(demo, before);
  }
}
