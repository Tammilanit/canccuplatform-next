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

/**
 * The pattern an example page gives: the game's name, as `wikiName` writes it, replaced by
 * `{Game_Name}`; null when the name is not in the address. Only a pattern whose link for the
 * example game is the example page itself counts, so a page written another way (`-`, `+`,
 * `%20`, lower case) asks the organiser to type the pattern. The last place the name stands wins:
 * a short name may also sit inside an earlier part (`/trusted/Rust`).
 */
export function derivePattern(example: string, name: string): string | null {
  let url: URL;
  try {
    url = new URL(example);
  } catch {
    return null;
  }
  const written = wikiName(name);
  if (written === "") return null;
  // As the address writes it: a query encodes what a path leaves (' → %27).
  const forms = new Set([
    written,
    new URL(`https://x/${written}`).pathname.slice(1),
    new URL(`https://x/?${written}`).search.slice(1),
  ]);
  // A path writes `.` and `..` as nothing, and searching for "" never ends.
  forms.delete("");
  const rest = url.href.slice(url.origin.length);
  const places: { at: number; form: string }[] = [];
  for (const form of forms) {
    for (let at = rest.indexOf(form); at >= 0; at = rest.indexOf(form, at + 1)) {
      places.push({ at, form });
    }
  }
  places.sort((a, b) => b.at - a.at || b.form.length - a.form.length);
  for (const { at, form } of places) {
    const pattern = url.origin + rest.slice(0, at) + PLACEHOLDER + rest.slice(at + form.length);
    if (sameAddress(wikiLink(pattern, name), url.href)) return pattern;
  }
  return null;
}

const sameAddress = (a: string, href: string): boolean => {
  try {
    return new URL(a).href === href;
  } catch {
    return false;
  }
};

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
