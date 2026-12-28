/**
 * What every organiser page must have (#782, docs/design/README.md decisions 8 and 9), as a test
 * helper the modules' page tests call on each page they draw: a description of at most two
 * sentences and 240 characters under the title, a tooltip on every status chip (but one inside a
 * link, which is part of the link's text and opens it on a tap), a label and a tooltip on every
 * icon-only button, and none of the platform's inner words (#1672). The shell's own header and menu
 * are the kit's, tested here; the check reads the page's `<main>`. lanstage_kit.page_check is its
 * twin.
 */
const MAIN = /<main\b[\s\S]*?<\/main>/;
const DESC = /<p class="lanstage-pagehead__desc">([\s\S]*?)<\/p>/;
// Pizza draws its order and holder states in its own colours (pizza-badge).
const BADGE = /<span class="(?:lanstage|pizza)-badge[^"]*"([^>]*)>([\s\S]*?)<\/span>/g;
const BUTTON = /<(button|a)\b([^>]*)>([\s\S]*?)<\/\1>/g;
const TIP_OPEN = '<span class="lanstage-tip">';
const MAX_DESCRIPTION = 240;
// Words the platform uses inside (a guild bound to an event, the player bundle, a window's prio,
// the later Cast track) that an organiser does not (#1672): the pages say connected, player
// version, priority. So are the roadmap's steps ("from step 6") and the audit ("Audited"), which
// the pages say as "Recorded with your name" (#1675); a numbered step of the page's own (a
// setup's "Step 2 ·", a story's "Step 3") passes. So are a screen's heartbeat, the ops sidecar
// and a brief's decision code in brackets, "(E8)" or "(D10 B)" (#1698): the pages say what the
// setting does, and the code stays in the brief. Matched as whole words, so "outbound" passes.
// So is a module's event name ("tournament.match.called", "pizza.order.done"), which the pages say
// in words ("When a match is called"; #1697): a module, a noun and a past tense, so a right
// ("agenda.items.write") or a cue ("tournament.start") is not one. So are the screens' inner parts,
// the playlist widget and a hero's idle view, and a docs file's path, which the pages say as the
// zone's playlist, what the hero picks, or not at all (#1699); a link's href is never read.
const INNER_WORD =
  /\b(?:un)?bound\b|\bunbind(?:ing)?\b|\bbundles?\b|\bprio\b|\bcast track\b|\b(?:from|in|until|by|after|before|since) step \d+[a-z]?\b|\baudited\b|\bheartbeats?\b|\bsidecar\b|\([DELOU]\d{1,2}(?: [A-D])?\)|\b(?:admin|agenda|bot|cast|games|matches|moments|notify|ops|pizza|screen|tenants|theming|tournament|voices)\.[a-z_]+\.(?:[a-z_]+ed|done)\b|\bplaylist widget\b|\bidle view\b|\bdocs\/[\w./-]*\.md\b/gi;
// What the page shows besides its text: a label, a tooltip, a placeholder, a confirm dialog's words.
const SHOWN_ATTR = /\s(?:aria-label|title|placeholder|data-ask-[a-z]+)="([^"]*)"/g;
const UNREAD = /<(script|style|template)\b[\s\S]*?<\/\1>/g;

// Python's html.unescape knows every HTML5 name; the twin decodes every number and the names the
// platform's markup writes, and counts any other name as the one character it stands for, so an
// icon written as `&times;` is still icon-only here (#1342).
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  minus: "\u2212",
  ndash: "\u2013",
  mdash: "\u2014",
  middot: "\u00b7",
  hellip: "\u2026",
  times: "\u00d7",
};
const decode = (m: string, e: string): string => {
  const n = /^#x([0-9a-f]+)$/i.exec(e)?.[1] ?? /^#(\d+)$/.exec(e)?.[1];
  if (n === undefined) return ENTITIES[e] ?? "\ufffd";
  const code = Number.parseInt(n, e[1]?.toLowerCase() === "x" ? 16 : 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd";
};
// A status chip in a description: its tooltip is shown on demand, not read as the description.
const TIP_TEXT = /<span\b[^>]*class="lanstage-tip__text"[^>]*>[\s\S]*?<\/span>/g;
const text = (markup: string): string =>
  markup
    .replace(/<[^>]+>/g, "")
    .replace(/&(#?\w+);/g, decode)
    .trim();

/** Each missing description, untipped chip or unlabelled icon button, in words. */
export function pageProblems(doc: string): string[] {
  const main = MAIN.exec(doc)?.[0] ?? doc;
  const problems: string[] = [];
  if (main.includes('class="lanstage-pagehead"')) {
    const desc = text((DESC.exec(main)?.[1] ?? "").replace(TIP_TEXT, ""));
    if (desc === "") problems.push("no page description");
    else if (desc.length > MAX_DESCRIPTION || (desc.match(/[.!?](?=\s|$)/g) ?? []).length > 2)
      problems.push(`page description longer than two sentences: ${desc}`);
  }
  for (const chip of main.matchAll(BADGE)) {
    const before = main.slice(0, chip.index);
    const inLink = before.lastIndexOf("<a ") > before.lastIndexOf("</a>");
    if (!(chip[1] ?? "").includes("aria-describedby=") && !inLink)
      problems.push(`status chip without a tooltip: ${text(chip[2] ?? "")}`);
  }
  for (const b of main.matchAll(BUTTON)) {
    const [whole, tag, attrs = "", inner = ""] = b;
    if (tag === "a" && !attrs.includes("lanstage-button")) continue;
    if (attrs.includes('aria-hidden="true"')) continue;
    if (text(inner).length > 1) continue;
    const label = /aria-label="([^"]*)"/.exec(attrs)?.[1];
    if (label === undefined)
      problems.push(`icon-only button without a label: ${whole.slice(0, 80)}`);
    else if (!main.slice(0, b.index).endsWith(TIP_OPEN))
      problems.push(`icon-only button without a tooltip: ${label}`);
  }
  problems.push(...innerWordProblems(main));
  return problems;
}

/**
 * Each inner word the markup shows, once, as it is written first: the part of `pageProblems` a
 * module also runs on text it draws in the browser or keeps in a catalogue.
 */
export function innerWordProblems(main: string): string[] {
  // A tag stands for what it shows (its labels and tooltips) between spaces, so neither two words
  // nor a word and a label run together.
  const said = main
    .replace(UNREAD, " ")
    .replace(/<[^>]*>/g, (tag) => ` ${[...tag.matchAll(SHOWN_ATTR)].map((m) => m[1]).join(" ")} `)
    .replace(/&(#?\w+);/g, decode);
  const seen = new Map<string, string>();
  for (const [word] of said.matchAll(INNER_WORD)) {
    if (!seen.has(word.toLowerCase())) seen.set(word.toLowerCase(), word);
  }
  return [...seen.values()].map((word) => `inner word on the page: "${word}"`);
}
