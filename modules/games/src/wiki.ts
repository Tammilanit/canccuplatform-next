/**
 * The wiki link (contracts/games.md, The wiki link): the event's wiki setting, the pattern with
 * `{Game_Name}` found from one example page, and each game's link from it, deterministic from the
 * pattern and the game's name. No wiki software is assumed and no wiki API is used.
 */
export const PLACEHOLDER = "{Game_Name}";

/** A name in wiki style: spaces become `_`, the first letter a capital, the rest URL-encoded. */
export function wikiName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  const first = trimmed.slice(0, 1).toUpperCase();
  let out = "";
  for (const ch of first + trimmed.slice(1)) out += ch === " " ? "_" : encodeURIComponent(ch);
  return out;
}

export const wikiLink = (pattern: string, name: string): string =>
  pattern.replace(PLACEHOLDER, wikiName(name));

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The pattern an example page gives: the game's name, in any of the forms wikis write it in an
 * address, replaced by `{Game_Name}`; null when the name is not in the address.
 */
export function derivePattern(example: string, name: string): string | null {
  let url: URL;
  try {
    url = new URL(example);
  } catch {
    return null;
  }
  const n = name.trim().replace(/\s+/g, " ");
  const forms = new Set([
    wikiName(n),
    n.replace(/ /g, "_"),
    encodeURIComponent(n.replace(/ /g, "_")),
    encodeURIComponent(n),
    encodeURIComponent(n).replace(/%20/g, "+"),
    n.replace(/ /g, "-"),
  ]);
  const rest = url.href.slice(url.origin.length);
  for (const form of [...forms].sort((a, b) => b.length - a.length)) {
    const at = new RegExp(escape(form), "i").exec(rest);
    if (at !== null) {
      return (
        url.origin + rest.slice(0, at.index) + PLACEHOLDER + rest.slice(at.index + form.length)
      );
    }
  }
  return null;
}

/** The event's wiki setting, as games_event keeps it. */
export interface WikiSetting {
  main: string | null;
  pattern: string | null;
  lan: boolean;
}

/** A game's wiki choice: the pattern's link, the crew's own address, or "no wiki page". */
export interface WikiChoice {
  url: string | null;
  none: boolean;
  /** The check's last clear answer for `checked_url`. */
  found: boolean | null;
  checked_url: string | null;
}

export interface WikiView {
  url: string;
  source: "pattern" | "own" | "main";
  lan: boolean;
}

/**
 * The link a game shows: the crew's own address; else the pattern's, unless the check found it
 * missing (404 or 410); else, and with "no wiki page", the main page; no main page, no link.
 */
export function wikiView(s: WikiSetting, name: string, c: WikiChoice): WikiView | null {
  const lan = s.lan;
  if (c.url !== null) return { url: c.url, source: "own", lan: lan && sameHost(c.url, s) };
  if (!c.none && s.pattern !== null) {
    const url = wikiLink(s.pattern, name);
    const missing = c.found === false && c.checked_url === url;
    if (!missing) return { url, source: "pattern", lan };
  }
  return s.main === null ? null : { url: s.main, source: "main", lan };
}

const hostOf = (u: string | null): string | null => {
  try {
    return u === null ? null : new URL(u).hostname;
  } catch {
    return null;
  }
};

/** The crew's own address is on the LAN only when it is on the wiki's host. */
const sameHost = (url: string, s: WikiSetting): boolean => {
  const h = hostOf(url);
  return h !== null && (h === hostOf(s.pattern) || h === hostOf(s.main));
};

/** The wiki's hostname: the pattern's, else the main page's. */
export const wikiHost = (s: { main: string | null; pattern: string | null }): string | null =>
  hostOf(s.pattern) ?? hostOf(s.main);
