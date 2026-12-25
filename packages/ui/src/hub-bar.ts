/**
 * The hub's one menu on every attendee page (#1555; L2 A, L12 A of docs/briefs/track-app.md): the
 * event's logo and name, the bell, and the bar, which sits at a phone's foot and in the header's
 * row on a PC. Its entries, their order, icons and words come only from hub-bar.json, which
 * kit-py's lanstage_kit.ui_hub reads too; test/hub-bar-cases.json holds both to one markup. It
 * works without script: More is a popover, Sign out a form; only the bell's count needs one.
 */
import { html, raw, type Html } from "./html.js";
import spec from "./hub-bar.json" with { type: "json" };
import EN from "./i18n/en.json" with { type: "json" };
import FI from "./i18n/fi.json" with { type: "json" };
import { icon, menuFor, LOGO_URL } from "./shell.js";

type Words = Readonly<Record<string, string>>;

/** packages/ui's texts by language (#1601): `hub.<entry id>` and the bar's own texts. The same
 * files kit-py's ui_hub reads; a Finnish text missing reads in English, said once. */
export const UI_TEXTS: Readonly<Record<string, Words>> = { en: EN, fi: FI };
const said = new Set<string>();

/** One packages/ui text in `lang`, English when `lang` has none. */
export function uiText(lang: string, key: string): string {
  const own = UI_TEXTS[lang]?.[key];
  if (own !== undefined) return own;
  if (lang !== "en" && !said.has(`${lang} ${key}`)) {
    said.add(`${lang} ${key}`);
    console.warn(`text ${key} has no ${lang}, shown in English`);
  }
  return UI_TEXTS.en?.[key] ?? key;
}

/** Theming's manifest (contracts/theming.md, The manifest), which every hub page links in its
 * head, so a browser offers the shortcut from any of them (#1582); kit-py's ui_base has its own. */
export const HUB_MANIFEST = "/theming/manifest.webmanifest";

export interface HubEntry {
  id: string;
  href?: string;
  icon: string;
  module?: string;
  served?: boolean;
  phone?: string;
  crew?: boolean;
  /** The bell's script, which counts the news this browser has not read (it is per browser). */
  script?: string;
}

export interface HubBarSpec {
  tabs: readonly HubEntry[];
  more: readonly HubEntry[];
  bell: HubEntry;
}

export const HUB_BAR: HubBarSpec = spec;

export interface HubBarOptions {
  event?: { name?: string | undefined } | undefined;
  /** The id of the page's entry (`now`, `games`, `food`, `play`, `privacy`, …): marked. */
  current?: string | undefined;
  /** The event's flags: an entry whose `<module>.enabled` is false is left out. */
  flags?: Readonly<Record<string, unknown>> | undefined;
  /** Who is signed in; null for a guest. */
  session: { rights: ReadonlySet<string> } | null;
  /** Where Sign in leads, with the way back to this page. */
  signIn: string;
  /** The unread news on the bell, for somebody signed in. */
  unread?: number | undefined;
  /** The page's language (the person's own, else the event's); one without texts reads English. */
  lang?: string | undefined;
  /**
   * The logo's address: the live theme's by default; the Theme studio's preview gives a draft's,
   * or null for a draft without one, so the preview shows the draft and not the published logo.
   */
  logoUrl?: string | null | undefined;
  /** The bell's count, which its script reads live; the Theme studio's preview leaves it out. */
  bellCount?: boolean | undefined;
}

const SHEET = "lanstage-hubmore";

/** The modules the flags switch off: `<module>.enabled` false. */
const offIn = (flags: Readonly<Record<string, unknown>>): string[] =>
  Object.entries(flags)
    .filter(([key, value]) => key.endsWith(".enabled") && value === false)
    .map(([key]) => key.slice(0, -".enabled".length));

/** The hub's header, bell and bar (HTML). */
export function hubBar(o: HubBarOptions, bar: HubBarSpec = HUB_BAR): Html {
  const lang = o.lang !== undefined && o.lang in UI_TEXTS ? o.lang : "en";
  const word = (key: string): string => uiText(lang, `hub.${key}`);
  const say = (e: HubEntry): string => word(e.id);
  const off = offIn(o.flags ?? {});
  const shown = (e: HubEntry): boolean =>
    e.served !== false && !(e.module !== undefined && off.includes(e.module));
  const here = (id: string) => (o.current === id ? raw(' aria-current="page"') : "");

  const tabs = bar.tabs.filter(shown);
  const narrow = tabs.filter((t) => t.phone === "more");
  const organiser =
    o.session === null ? undefined : menuFor(o.session.rights, off)[0]?.items[0]?.href;
  const more = bar.more.filter((e) => shown(e) && (e.crew !== true || organiser !== undefined));
  // More is the page's place too while the page sits in its sheet: always for its own entries,
  // on a phone for the wide tabs (ui.css shows the mark there only).
  const inMore = more.some((e) => e.id === o.current);
  const inNarrow = narrow.some((e) => e.id === o.current);
  const moreCls = inMore
    ? " lanstage-hubbar__item--in"
    : inNarrow
      ? " lanstage-hubbar__item--here"
      : "";

  const tab = (t: HubEntry): Html =>
    html`<a class="lanstage-hubbar__item${t.phone === "more" ? " lanstage-hubbar__item--wide" : ""}" href="${t.href ?? "/"}"${here(t.id)} data-hub="${t.id}">${icon(t.icon)}<span>${say(t)}</span></a>`;
  const item = (e: HubEntry, cls = ""): Html =>
    html`<a class="lanstage-hubmore__item${cls}" href="${e.crew === true ? (organiser ?? "/admin/") : (e.href ?? "/")}"${here(e.id)} data-hub="${e.id}">${icon(e.icon)}<span>${say(e)}</span></a>`;
  const way =
    o.session === null
      ? html`<a class="lanstage-hubmore__item" href="${o.signIn}" data-hub="sign_in">${icon("users")}<span>${word("sign_in")}</span></a>`
      : html`<form method="post" action="/admin/sign-out"><button class="lanstage-hubmore__item" type="submit" data-hub="sign_out">${icon("out")}<span>${word("sign_out")}</span></button></form>`;

  const unread = o.session !== null && o.unread !== undefined && o.unread > 0 ? o.unread : 0;
  // The only script the menu loads: the count is per browser (what the bell page last showed it),
  // so no server can draw it, and every page with the menu shows it.
  const script = bar.bell.script;
  const count =
    script !== undefined && o.bellCount !== false
      ? html`<script src="${script}" defer></script>`
      : "";
  const bell = shown(bar.bell)
    ? html`<a class="lanstage-hubbell" href="${bar.bell.href ?? "/"}" aria-label="${unread > 0 ? `${say(bar.bell)}, ${word("unread").replace("{n}", String(unread))}` : say(bar.bell)}"${here(bar.bell.id)} data-hub="${bar.bell.id}">${icon(bar.bell.icon)}${unread > 0 ? html`<span class="lanstage-hubbell__count" aria-hidden="true">${unread}</span>` : ""}</a>${count}`
    : "";

  const logoUrl = o.logoUrl === undefined ? LOGO_URL : o.logoUrl;
  const logo =
    logoUrl === null ? "" : html`<img class="lanstage-hubhead__logo" src="${logoUrl}" alt="">`;

  return html`<header class="lanstage-hubhead"><a class="lanstage-hubhead__event" href="/">${logo}<span class="lanstage-hubhead__name">${o.event?.name ?? word("event")}</span></a><nav class="lanstage-hubbar" aria-label="${word("hub")}">${tabs.map(tab)}<button class="lanstage-hubbar__item${moreCls}" type="button" popovertarget="${SHEET}" data-hub="more">${icon("more")}<span>${word("more")}</span></button></nav>${bell}<div class="${SHEET}" id="${SHEET}" popover>${narrow.map((t) => item(t, " lanstage-hubmore__item--phone"))}${more.map((e) => item(e))}${way}</div></header>`;
}
