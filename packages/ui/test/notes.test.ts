import { describe, expect, it } from "vitest";
import { noteHtml } from "../src/notes.js";

const out = (md: string) => noteHtml(md).toString();

describe("a crew's note as HTML (contracts/games.md, Links and notes)", () => {
  it("paragraphs keep their line breaks", () => {
    expect(out("Server: a.example.org\nPassword: ask\n\nRound 1 on the hour.")).toBe(
      "<p>Server: a.example.org<br>Password: ask</p><p>Round 1 on the hour.</p>",
    );
  });

  it("bullets and numbered lists", () => {
    expect(out("- Team size 5\n* No voice\n\n1. Join\n2) Wait")).toBe(
      "<ul><li>Team size 5</li><li>No voice</li></ul><ol><li>Join</li><li>Wait</li></ol>",
    );
  });

  it("bold, italics, code and headings", () => {
    expect(out("## Rules\n**Bring** your *own* `mouse`")).toBe(
      "<h3>Rules</h3><p><strong>Bring</strong> your <em>own</em> <code>mouse</code></p>",
    );
  });

  it("links open http(s) addresses in a new tab, and nothing else", () => {
    expect(out("[Our wiki](https://wiki.example.org/a?b=1&c=2)")).toBe(
      '<p><a href="https://wiki.example.org/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">Our wiki</a></p>',
    );
    expect(out("[x](javascript:alert(1))")).toBe("<p>[x](javascript:alert(1))</p>");
  });

  it("bold and italics never reach into a link's address; they still mark its text and around it", () => {
    expect(out("[Rules](https://wiki.example.org/a*b*c) and [x](https://e.org/**y**)")).toBe(
      '<p><a href="https://wiki.example.org/a*b*c" target="_blank" rel="noopener noreferrer">Rules</a> and <a href="https://e.org/**y**" target="_blank" rel="noopener noreferrer">x</a></p>',
    );
    expect(out("*see [the **rules**](https://e.org/a*b)*")).toBe(
      '<p><em>see <a href="https://e.org/a*b" target="_blank" rel="noopener noreferrer">the <strong>rules</strong></a></em></p>',
    );
  });

  it("raw HTML is escaped, never passed through", () => {
    expect(out('<img src=x onerror="a()"> **<b>**')).toBe(
      "<p>&lt;img src=x onerror=&quot;a()&quot;&gt; <strong>&lt;b&gt;</strong></p>",
    );
  });

  it("an empty note is nothing", () => {
    expect(out("  \n\n ")).toBe("");
  });
});
