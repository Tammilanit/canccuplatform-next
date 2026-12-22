/**
 * A crew's note as HTML (contracts/games.md, Links and notes): the small Markdown a note needs
 * (paragraphs with their line breaks, lists, headings, bold, italics, code, links), with no
 * dependency. Everything is escaped first and raw HTML is never passed through: the crew writes
 * it, attendees read it, so it must never carry markup of its own. A link opens only an http(s)
 * address, in a new tab.
 */
import { escapeHtml, raw } from "./html.js";
import type { Html } from "./html.js";

const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBER = /^\s*\d{1,9}[.)]\s+(.*)$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;

const marks = (text: string): string =>
  text
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");

/**
 * The inline marks on text already escaped; a code span keeps its text as it is. A link built
 * waits behind a placeholder while bold and italics run, so a `*` in its address stays one.
 */
function inline(escaped: string): string {
  return escaped
    .split(/(`[^`]+`)/)
    .map((part, i) => {
      if (i % 2 === 1) return `<code>${part.slice(1, -1)}</code>`;
      const links: string[] = [];
      // NUL never belongs in a note, so the placeholders cannot be faked.
      const held = part
        .replaceAll("\u0000", "")
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, text: string, url: string) => {
          links.push(
            `<a href="${url}" target="_blank" rel="noopener noreferrer">${marks(text)}</a>`,
          );
          return `\u0000${String(links.length - 1)}\u0000`;
        });
      // Split on the NULs, a link's number sits at every odd place.
      return marks(held)
        .split("\u0000")
        .map((s, j) => (j % 2 === 1 ? (links[Number(s)] ?? "") : s))
        .join("");
    })
    .join("");
}

export function noteHtml(markdown: string): Html {
  const out: string[] = [];
  let para: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  const flush = () => {
    if (para.length > 0) out.push(`<p>${para.map(inline).join("<br>")}</p>`);
    para = [];
    if (list !== null)
      out.push(
        `<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${list.tag}>`,
      );
    list = null;
  };
  for (const line of escapeHtml(markdown).replace(/\r\n?/g, "\n").split("\n")) {
    const bullet = BULLET.exec(line)?.[1];
    const number = bullet === undefined ? NUMBER.exec(line)?.[1] : undefined;
    const item = bullet ?? number;
    if (item !== undefined) {
      const tag = bullet !== undefined ? "ul" : "ol";
      if (para.length > 0 || (list !== null && list.tag !== tag)) flush();
      list ??= { tag, items: [] };
      list.items.push(item);
      continue;
    }
    if (line.trim() === "") {
      flush();
      continue;
    }
    const heading = HEADING.exec(line)?.[1];
    if (heading !== undefined) {
      flush();
      // A note sits under the page's own headings: its headings are one level below a card's.
      out.push(`<h3>${inline(heading)}</h3>`);
      continue;
    }
    if (list !== null) flush();
    para.push(line.trim());
  }
  flush();
  return raw(out.join(""));
}
