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
 * An address part percent-decoded, with where each decoded UTF-16 unit starts and ends in the
 * part, so a match in the decoded text maps back to the address as it is written. Each character
 * is decoded on its own (#1590), so a name right after another escape (`Games%3A%C3%9C…`) starts
 * on its own escapes. An escape that is no whole UTF-8 character stays as it is.
 */
function decoded(part: string): { text: string; from: number[]; to: number[] } {
  let text = "";
  const from: number[] = [];
  const to: number[] = [];
  const push = (chars: string, start: number, end: number) => {
    for (let k = 0; k < chars.length; k++) {
      from.push(start);
      to.push(end);
    }
    text += chars;
  };
  for (let i = 0; i < part.length;) {
    const n = 3 * utf8Length(part, i);
    if (n > 0) {
      try {
        push(decodeURIComponent(part.slice(i, i + n)), i, i + n);
        i += n;
        continue;
      } catch {
        /* no whole UTF-8 character: kept as written below */
      }
    }
    const ch = String.fromCodePoint(part.codePointAt(i) as number);
    push(ch, i, i + ch.length);
    i += ch.length;
  }
  return { text, from, to };
}

/** The escapes one UTF-8 character takes from its lead escape at `i`; 0 when none is there. */
function utf8Length(part: string, i: number): number {
  const m = /^%([0-9A-Fa-f]{2})/.exec(part.slice(i, i + 3));
  if (m === null) return 0;
  const lead = parseInt(m[1] as string, 16);
  if (lead < 0x80) return 1;
  if (lead >= 0xf0) return 4;
  if (lead >= 0xe0) return 3;
  return 2;
}

const decodedHref = (href: string): string => decoded(href).text;

/**
 * The pattern an example page gives: the game's name in wiki style replaced by `{Game_Name}`;
 * null when the name is not in the address. The address and the name are compared percent-decoded
 * (#1590), so a page that writes `:` or `,` as it is or encoded is found either way. Only a
 * pattern whose link for the example game is the example page itself counts, so a page written
 * another way (`-`, `+`, `%20`, lower case) asks the organiser to type the pattern. The last place
 * the name stands wins: a short name may also sit inside an earlier part (`/trusted/Rust`).
 */
export function derivePattern(example: string, name: string): string | null {
  let url: URL;
  try {
    url = new URL(example);
  } catch {
    return null;
  }
  // wikiName writes only whole escapes, so its own decoding never throws.
  const target = decodeURIComponent(wikiName(name));
  // An empty name stands everywhere and names no page.
  if (target === "") return null;
  const rest = url.href.slice(url.origin.length);
  const { text, from, to } = decoded(rest);
  for (
    let at = text.lastIndexOf(target);
    at >= 0;
    at = at === 0 ? -1 : text.lastIndexOf(target, at - 1)
  ) {
    const end = at + target.length - 1;
    // A match must cover whole characters as the address writes them, never half an escape.
    if ((at > 0 && from[at - 1] === from[at]) || to[end + 1] === to[end]) continue;
    const pattern = url.origin + rest.slice(0, from[at]) + PLACEHOLDER + rest.slice(to[end]);
    if (sameAddress(wikiLink(pattern, name), url.href)) return pattern;
  }
  return null;
}

/** The same page: the same address once both are percent-decoded. */
const sameAddress = (a: string, href: string): boolean => {
  try {
    return decodedHref(new URL(a).href) === decodedHref(href);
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
