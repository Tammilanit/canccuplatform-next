// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../src/words.js";
import { renderTree } from "../src/tree.js";
import type { TreeNode } from "../src/tree.js";

const html = (nodes: TreeNode[], view: Record<string, unknown>): string => {
  const box = document.createElement("div");
  box.append(...renderTree(nodes, view));
  return box.innerHTML;
};

describe("the template tree renderer (contracts/theming.md, The parsed tree)", () => {
  it("draws text and fields as text, never as markup", () => {
    const nodes: TreeNode[] = [{ text: "Hi " }, { field: "name" }, { text: "!" }];
    expect(html(nodes, { name: "<b>Ann</b>" })).toBe("Hi &lt;b&gt;Ann&lt;/b&gt;!");
  });

  it("shows strings and numbers; booleans, null, objects, lists and missing fields are empty", () => {
    const f = (v: unknown) => html([{ field: "v" }], { v });
    expect(f(7)).toBe("7");
    expect(f(1.5)).toBe("1.5");
    for (const v of [true, false, null, { a: 1 }, [1], undefined]) expect(f(v)).toBe("");
  });

  it("reads dotted names, innermost section first, then outwards", () => {
    const nodes: TreeNode[] = [
      { field: "game.name" },
      {
        section: "items",
        inverted: false,
        children: [{ field: "name" }, { text: "/" }, { field: "title" }, { text: ";" }],
      },
    ];
    const view = {
      title: "T",
      game: { name: "G" },
      items: [{ name: "a" }, { name: "b", title: "X" }],
    };
    expect(html(nodes, view)).toBe("Ga/T;b/X;");
  });

  it("shows a section for a non-empty list, an object or a truthy scalar, and inverted when not", () => {
    const sec = (v: unknown, inverted = false) =>
      html([{ section: "v", inverted, children: [{ text: "y" }] }], { v });
    expect([sec([1, 2]), sec({}), sec(true), sec("x"), sec(3)]).toEqual(["yy", "y", "y", "y", "y"]);
    expect([sec([]), sec(false), sec(null), sec(""), sec(undefined)]).toEqual(["", "", "", "", ""]);
    expect([sec([], true), sec(false, true), sec([1], true)]).toEqual(["y", "y", ""]);
  });

  it("builds only allowed elements and attributes, and skips what it does not know", () => {
    const nodes: TreeNode[] = [
      {
        element: "div",
        attrs: {
          class: [{ text: "t-row t-state-" }, { field: "state" }],
          "aria-label": [{ field: "name" }],
          onclick: [{ text: "x()" }],
          style: [{ text: "color:red" }],
        },
        children: [
          { element: "script", attrs: {}, children: [{ text: "alert(1)" }] },
          { element: "br", attrs: {}, children: [{ text: "never" }] },
          { unknown: 1 } as unknown as TreeNode,
          { text: "ok" },
        ],
      },
    ];
    expect(html(nodes, { state: "li ve!x Y", name: "Ann" })).toBe(
      '<div class="t-row t-state-livex" aria-label="Ann"><br>ok</div>',
    );
  });

  it("lets an image load only same-host paths and data images", () => {
    const img = (src: string) =>
      html(
        [{ element: "img", attrs: { src: [{ field: "u" }], alt: [{ text: "a" }] }, children: [] }],
        {
          u: src,
        },
      );
    expect(img("/theming/a/x.png")).toBe('<img src="/theming/a/x.png" alt="a">');
    expect(img("data:image/svg+xml;base64,AAAA")).toContain('src="data:image/svg+xml;base64,AAAA"');
    for (const bad of [
      "//evil.test/x.png",
      "/\\evil.test/x.png",
      "https://evil.test/x.png",
      "javascript:alert(1)",
      "",
    ]) {
      expect(img(bad)).toBe('<img alt="a">');
    }
  });

  it("stops at eight nested sections, as theming's parser does", () => {
    let node: TreeNode = { text: "deep" };
    for (let i = 0; i < 9; i++) node = { section: "v", inverted: false, children: [node] };
    expect(html([node], { v: true })).toBe("");
  });
});

// #1397: the motion layer (motion.ts) matches a value with its own by this key alone, so a row
// added or gone, or two rows with equal values, never moves an animation to another element.
describe("the motion keys the renderer gives (#1397)", () => {
  const keysOf = (nodes: TreeNode[], view: Record<string, unknown>): string[] => {
    const box = document.createElement("div");
    box.append(...renderTree(nodes, view));
    return [...box.querySelectorAll("[data-motion-key]")].map(
      (el) => `${el.getAttribute("data-motion-key") ?? ""}=${el.textContent}`,
    );
  };
  const row: TreeNode = {
    section: "rows",
    inverted: false,
    children: [
      {
        element: "li",
        attrs: {},
        children: [
          { element: "strong", attrs: {}, children: [{ field: "name" }] },
          { element: "span", attrs: {}, children: [{ text: "+" }, { field: "players" }] },
          { element: "em", attrs: {}, children: [{ text: "players" }] },
        ],
      },
    ],
  };

  it("keys each element that shows a field by its row's id and the field", () => {
    const view = { rows: [{ id: "a", name: "Ann", players: 3 }, { id: "b", name: "Bo", players: 3 }] }; // prettier-ignore
    expect(keysOf([row], view)).toEqual([
      "rows=a:name=Ann",
      "rows=a:players=+3",
      "rows=b:name=Bo",
      "rows=b:players=+3",
    ]);
  });

  it("keeps a row's keys when a row is added before it", () => {
    const one = { rows: [{ game_id: "g2", name: "B", players: 4 }] };
    const two = { rows: [{ game_id: "g1", name: "A", players: 9 }, ...one.rows] };
    expect(keysOf([row], two).slice(2)).toEqual(keysOf([row], one));
  });

  it("takes the row's own id, else its name, else its place", () => {
    const keys = (item: Record<string, unknown>) => keysOf([row], { rows: [item] })[0];
    expect(keys({ id: "i", game_id: "g", name: "N" })).toBe("rows=i:name=N");
    expect(keys({ game_id: null, application_id: "app", name: "N" })).toBe("rows=app:name=N");
    expect(keys({ seq: 4, name: "N" })).toBe("rows=4:name=N");
    expect(keys({ name: "N" })).toBe("rows=N:name=N");
    expect(keysOf([row], { rows: [{ players: 1 }, { players: 2 }] })).toEqual([
      "rows#0:name=",
      "rows#0:players=+1",
      "rows#1:name=",
      "rows#1:players=+2",
    ]);
  });

  // PR #1398 review: told apart by their order, a removed row would move its value to the next.
  it("tells rows that share a name apart by their time, else keys none of them", () => {
    const at = (name: string, starts_at?: string) => ({ name, players: 1, starts_at });
    expect(keysOf([row], { rows: [at("A", "19:00"), at("A", "20:00"), at("B")] })).toEqual([
      "rows=A@19:00:name=A",
      "rows=A@19:00:players=+1",
      "rows=A@20:00:name=A",
      "rows=A@20:00:players=+1",
      "rows=B:name=B",
      "rows=B:players=+1",
    ]);
    expect(keysOf([row], { rows: [at("A"), at("A", "20:00"), at("B")] })).toEqual([
      "rows=A@20:00:name=A",
      "rows=A@20:00:players=+1",
      "rows=B:name=B",
      "rows=B:players=+1",
    ]);
    expect(keysOf([row], { rows: [at("A", "19:00"), at("A", "19:00")] })).toEqual([]);
  });

  it("names the sections over objects on the way, and keys no element without a field", () => {
    const nodes: TreeNode[] = [
      { element: "p", attrs: {}, children: [{ text: "static" }] },
      {
        section: "game",
        inverted: false,
        children: [
          { element: "b", attrs: { class: [{ field: "name" }] }, children: [{ field: "name" }] },
        ],
      },
    ];
    expect(keysOf(nodes, { game: { name: "chess" } })).toEqual(["game:name=chess"]);
  });
});

describe("the platform's words in a template (#1606)", () => {
  afterEach(() => setLanguage("en"));

  it("reads {{say.<key>}} in the screen's language, under every section", () => {
    const tree: TreeNode[] = [
      { field: "say.frame.identify" },
      { section: "rows", inverted: false, children: [{ field: "say.frame.no_zone" }] },
    ];
    const text = () =>
      renderTree(tree, { rows: [{ name: "a" }] })
        .map((n) => n.textContent)
        .join("|");
    expect(text()).toBe("Identify|No zone");
    setLanguage("fi");
    expect(text()).toBe("Tunnista|Ei aluetta");
  });

  // A word is no value: a label that is only words keys no motion, and one beside a value keeps
  // the value's key, so a language change neither rolls nor flashes anything (motion.ts).
  it("keys a motion by the view's fields only, never by the words", () => {
    const nodes: TreeNode[] = [
      { element: "p", attrs: {}, children: [{ field: "say.frame.identify" }] },
      { element: "b", attrs: {}, children: [{ field: "n" }, { text: " " }, { field: "say.frame.no_zone" }] },
    ]; // prettier-ignore
    const box = document.createElement("div");
    box.append(...renderTree(nodes, { n: 3 }));
    const keys = [...box.querySelectorAll("[data-motion-key]")].map((el) => el.getAttribute("data-motion-key")); // prettier-ignore
    expect(keys).toEqual(["n"]);
  });

  it("lets a view's own field named say win, as Mustache's innermost scope does", () => {
    const text = renderTree([{ field: "say" }], { say: "own" })
      .map((n) => n.textContent)
      .join("");
    expect(text).toBe("own");
  });
});
