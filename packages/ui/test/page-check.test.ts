import { describe, expect, it } from "vitest";
import { pageProblems } from "../src/page-check.js";
import { shellPage } from "../src/shell.js";
import { iconButton, statusChip } from "../src/tip.js";
import { html, raw, type Html } from "../src/html.js";

describe("pageProblems (#782)", () => {
  it("names what a page lacks", () => {
    const bare =
      '<main><div class="lanstage-pagehead"><h1>X</h1></div><span class="lanstage-badge lanstage-badge--down">Down</span>' +
      '<button aria-label="Less">&minus;</button><button>Save</button></main>';
    expect(pageProblems(bare)).toEqual([
      "no page description",
      "status chip without a tooltip: Down",
      "icon-only button without a tooltip: Less",
    ]);
  });

  it("passes a page that keeps the rules, and flags a long description", () => {
    const body = html`${statusChip("down", "Down", "It does not answer.")}${iconButton({ icon: "close", label: "Remove" })}`;
    expect(
      pageProblems(String(shellPage({ title: "X", description: "What X is for.", body }))),
    ).toEqual([]);
    expect(
      pageProblems(String(shellPage({ title: "X", description: "One. Two. Three.", body: "" }))),
    ).toEqual(["page description longer than two sentences: One. Two. Three."]);
  });

  it("leaves out a chip inside a link, which is part of the link's text", () => {
    const chip = '<span class="lanstage-badge lanstage-badge--down">Off</span>';
    const row = raw(`<a class="row" href="/i">Dinner ${chip}</a>`);
    const page = (body: Html) => String(shellPage({ title: "X", description: "For X.", body }));
    expect(pageProblems(page(row))).toEqual([]);
    expect(pageProblems(page(html`${row}${raw(chip)}`))).toEqual([
      "status chip without a tooltip: Off",
    ]);
  });

  it("counts entities as the characters they stand for, as the Python twin does", () => {
    const coded = shellPage({
      title: "X",
      description: raw("One&#46; Two&#x2e; Three&#46;"),
      body: "",
    });
    expect(pageProblems(String(coded))).toEqual([
      "page description longer than two sentences: One. Two. Three.",
    ]);
  });

  // Python's html.unescape knows every HTML5 name: `&times;` is one character there (#1342).
  it("flags an icon-only button written as any named entity, as the Python twin does", () => {
    const body = raw(
      '<button aria-label="Close">&times;</button><button aria-label="Up">&uarr;</button>',
    );
    expect(pageProblems(String(shellPage({ title: "X", description: "For X.", body })))).toEqual([
      "icon-only button without a tooltip: Close",
      "icon-only button without a tooltip: Up",
    ]);
  });

  it("leaves a chip's tooltip out of the description", () => {
    const chip = statusChip("plain", "Draft", "Kept here. Not published. Yours.");
    const page = shellPage({
      title: "X",
      description: html`${chip} Nothing published yet.`,
      body: "",
    });
    expect(pageProblems(String(page))).toEqual([]);
  });

  // Pizza draws its states in its own colours (pizza-badge), and they need a tooltip as well.
  it("counts a pizza-badge without a tooltip as a problem", () => {
    const body = raw('<span class="pizza-badge pizza-badge--warn">Waiting</span>');
    expect(pageProblems(String(shellPage({ title: "X", description: "For X.", body })))).toEqual([
      "status chip without a tooltip: Waiting",
    ]);
  });

  // A form's hidden default button (Enter submits it) is no button anyone sees or tabs to.
  it("leaves out a button hidden from everyone", () => {
    const body = raw(
      '<button type="submit" disabled hidden tabindex="-1" aria-hidden="true"></button>',
    );
    expect(pageProblems(String(shellPage({ title: "X", description: "For X.", body })))).toEqual(
      [],
    );
  });
  // The organiser pages say things in plain words (#1672): the platform's inner words are a
  // problem wherever the page shows them, a confirm dialog's words and a label too.
  it("names an inner word in the page's text or its shown attributes", () => {
    const body = raw(
      '<p>Demo server · bound</p><form data-ask-title="Unbind Demo?"><button>Go</button></form>' +
        '<span title="all on bundle 0.4.0">4 screens</span><p>prio 10</p>' +
        "<li>Stream (Cast track, later)</li>",
    );
    expect(pageProblems(String(shellPage({ title: "X", description: "For X.", body })))).toEqual([
      'inner word on the page: "bound"',
      'inner word on the page: "Unbind"',
      'inner word on the page: "bundle"',
      'inner word on the page: "prio"',
      'inner word on the page: "Cast track"',
    ]);
  });

  // A roadmap step and the audit are the platform's plan and its record, not the crew's (#1675).
  it("names a roadmap step and the audit word", () => {
    const body = raw(
      "<p>Posted by the bot from step 6.</p><p>Audited: who, what, when.</p>" +
        '<span title="which the tournament sends in step 7">Waiting</span><p>Is audited.</p>',
    );
    expect(pageProblems(String(shellPage({ title: "X", description: "For X.", body })))).toEqual([
      'inner word on the page: "from step 6"',
      'inner word on the page: "Audited"',
      'inner word on the page: "in step 7"',
    ]);
  });

  // A screen's heartbeat, the ops sidecar and a brief's decision code are the platform's (#1698).
  it("names the stack's words and a brief's decision code", () => {
    const body = raw(
      "<label>Heartbeat</label><p>Runs through the ops sidecar.</p>" +
        "<p>An automatic restart waits (E8).</p><p>Superadmin only (D10 B).</p>",
    );
    expect(pageProblems(String(shellPage({ title: "X", description: "For X.", body })))).toEqual([
      'inner word on the page: "Heartbeat"',
      'inner word on the page: "sidecar"',
      'inner word on the page: "(E8)"',
      'inner word on the page: "(D10 B)"',
    ]);
    const own = raw("<p>Press F5 (F5) or take seat (A12); Round 2 (R2) of the cup.</p>");
    expect(
      pageProblems(String(shellPage({ title: "X", description: "For X.", body: own }))),
    ).toEqual([]);
  });

  // A module's event name is the platform's; the pages say when in words (#1697).
  it("names a module's event name, but not a right, a cue or a host", () => {
    const body = raw(
      "<p>On tournament.match.called</p><p>until pizza.order.done</p>" +
        '<span title="games.surge.started">Hot</span>',
    );
    expect(pageProblems(String(shellPage({ title: "X", description: "For X.", body })))).toEqual([
      'inner word on the page: "tournament.match.called"',
      'inner word on the page: "pizza.order.done"',
      'inner word on the page: "games.surge.started"',
    ]);
    const other = raw(
      "<p>Needs agenda.items.write</p><p>Cue tournament.start</p><p>demo.example.org</p>" +
        '<script>on("pizza.order.placed")</script><input name="x" value="moments.scene.changed">',
    );
    expect(
      pageProblems(String(shellPage({ title: "X", description: "For X.", body: other }))),
    ).toEqual([]);
  });

  // The screens' inner parts and a docs file are the platform's, not the crew's (#1699).
  it("names the screens' inner parts and a docs path, but not a playlist, a widget or a view", () => {
    const body = raw(
      "<p>Plays in the playlist widget.</p><p>The hero shows its idle view.</p>" +
        '<span title="the kiosk guide: docs/screen-kiosk.md">Guide</span>',
    );
    expect(pageProblems(String(shellPage({ title: "X", description: "For X.", body })))).toEqual([
      'inner word on the page: "playlist widget"',
      'inner word on the page: "idle view"',
      'inner word on the page: "docs/screen-kiosk.md"',
    ]);
    const other = raw(
      "<p>A playlist plays in a widget.</p><p>Pick a view.</p><p>Idle screens dim.</p>" +
        '<a href="/docs/guide.md">Guide</a>',
    );
    expect(
      pageProblems(String(shellPage({ title: "X", description: "For X.", body: other }))),
    ).toEqual([]);
  });

  it("leaves a numbered step of the page's own: a setup's or a story's", () => {
    const body = raw(
      "<h2>Step 2 · Add it to your server</h2><p>Step 4 lists them.</p>" +
        "<legend>Step 1</legend><p>Step 3 removed</p>",
    );
    expect(pageProblems(String(shellPage({ title: "X", description: "For X.", body })))).toEqual(
      [],
    );
  });

  it("leaves inner words in markup no one reads: classes, links, values and scripts", () => {
    const body = raw(
      '<a class="bot-unbind" href="/bot/?done=unbound">Disconnect</a>' +
        '<input type="hidden" name="kind" value="bound"><script>const bundle = 1;</script>' +
        "<p>Outbound and rebound are other words.</p>",
    );
    expect(pageProblems(String(shellPage({ title: "X", description: "For X.", body })))).toEqual(
      [],
    );
  });
});
