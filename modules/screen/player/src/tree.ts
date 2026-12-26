/**
 * Draws a parsed template (contracts/theming.md, The parsed tree) with createElement and
 * textContent only: template text and data are never joined into a string and parsed as HTML, so
 * data can never become markup. A node or attribute the renderer does not know is skipped, so a
 * newer theme's tree still draws on an older player.
 */
import { sayScope } from "./words.js";

export type TreeNode =
  | { text: string }
  | { field: string }
  | { section: string; inverted: boolean; children: TreeNode[] }
  | { element: string; attrs: Record<string, TreeNode[]>; children: TreeNode[] };

// theming.md, Widget templates: the only elements and attributes a template may hold.
const ELEMENTS = new Set([
  "div", "span", "p", "h1", "h2", "h3", "h4", "ul", "ol", "li", "strong", "em", "b", "i",
  "small", "br", "img", "figure", "figcaption", "time", "table", "thead", "tbody", "tr", "th", "td",
]); // prettier-ignore
const ATTRS = new Set([
  "class", "alt", "aria-label", "aria-hidden", "datetime", "colspan", "rowspan", "src",
]); // prettier-ignore
const VOID = new Set(["br", "img"]);
const MAX_DEPTH = 8;
// The page's CSP lets images load from its own host and `data:` only; anything else is left out
// rather than left to the browser to refuse, so a theme can never make a screen fetch elsewhere.
// Browsers read `/\host` as `//host`, so a backslash after the slash is refused too.
const IMAGE_SRC = /^(\/(?![/\\])|data:image\/(png|jpeg|webp|gif|svg\+xml)[;,])/;

/** Whether the page may load `url` as an image: its own host or a `data:` image. */
export const isImageSrc = (url: string): boolean => IMAGE_SRC.test(url);

type Scope = readonly unknown[];

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Mustache's lookup: the first scope, innermost first, whose object has the first segment. */
function lookup(name: string, scopes: Scope): unknown {
  const [head, ...rest] = name.split(".");
  for (let i = scopes.length - 1; i >= 0; i--) {
    const scope = scopes[i];
    if (isObject(scope) && head !== undefined && head in scope) {
      return rest.reduce<unknown>((v, key) => (isObject(v) ? v[key] : undefined), scope[head]);
    }
  }
  return undefined;
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  return "";
}

/** What a section repeats over: one scope per showing, none when it shows nothing. */
function showings(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (isObject(value) || value === true) return [value];
  if ((typeof value === "string" || typeof value === "number") && value !== "") return [value];
  return [];
}

function attrText(nodes: TreeNode[], scopes: Scope, inClass: boolean, depth: number): string {
  let out = "";
  for (const node of nodes) {
    if (!isObject(node)) continue;
    if ("text" in node && typeof node.text === "string") out += node.text;
    else if ("field" in node && typeof node.field === "string") {
      const value = asText(lookup(node.field, scopes));
      // Data may lengthen a class name, never add one of its own.
      out += inClass ? value.replace(/[^a-z0-9-]/g, "") : value;
    } else if ("section" in node && Array.isArray(node.children) && depth < MAX_DEPTH) {
      for (const { scopes: scope } of sectionScopes(node, scopes, "")) {
        out += attrText(node.children, scope, inClass, depth + 1);
      }
    }
  }
  return out;
}

/**
 * The fields that name a list's row, first found first: its own id, a Discord game's application,
 * a food order's number, then its name or title. A row with none is known by its place.
 */
const ROW_IDS = ["id", "game_id", "application_id", "seq", "key", "name", "label", "title"];
/** What tells apart rows that share their name (every run-of-show mark is "Pizza order closes"). */
const ROW_TIES = ["at", "starts_at"];

const firstOf = (item: unknown, fields: string[]): string | undefined =>
  (isObject(item) ? fields.map((k) => item[k]) : [item]).map(asText).find((v) => v !== "");

/**
 * Each row's part of a motion key: `games=g12`, `marks=Pizza order closes@2026-06-01T19:00:00Z`
 * when its name repeats, or `games#3` for a row known only by its place. Rows whose name still
 * repeats get none (null): told apart by their order, a removed one would move its value to the
 * next (PR #1398 review), so they rather never roll or flap.
 */
function rowKeys(section: string, items: unknown[]): (string | null)[] {
  const ids = items.map((item) => firstOf(item, ROW_IDS));
  const count = (list: (string | undefined)[], id: string) => list.filter((v) => v === id).length;
  const tied = ids.map((id, i) => {
    if (id === undefined || count(ids, id) === 1) return id;
    const tie = firstOf(items[i], ROW_TIES);
    return tie === undefined ? undefined : `${id}@${tie}`;
  });
  return ids.map((id, i) => {
    if (id === undefined) return `${section}#${String(i)}`;
    const key = tied[i];
    return key === undefined || count(tied, key) > 1 ? null : `${section}=${key}`;
  });
}

function sectionScopes(
  node: { section: string; inverted: boolean; children: TreeNode[] },
  scopes: Scope,
  path: string | null,
): { scopes: Scope; path: string | null }[] {
  const value = lookup(node.section, scopes);
  const items = showings(value);
  if (node.inverted) return items.length === 0 ? [{ scopes, path }] : [];
  const keys = Array.isArray(value) ? rowKeys(node.section, items) : [];
  const at = (part: string | null | undefined) =>
    path === null || part === null
      ? null
      : `${path === "" ? "" : `${path}/`}${part ?? node.section}`;
  return items.map((item, i) => ({ scopes: [...scopes, item], path: at(keys[i]) }));
}

/**
 * What one build hands down: the motion path (the sections on the way, each row by its id; null
 * inside a row that has no key of its own) and the fields the element being built shows as its
 * own text.
 */
interface Walk {
  path: string | null;
  fields: string[];
}

function build(nodes: TreeNode[], scopes: Scope, depth: number, walk: Walk): Node[] {
  const out: Node[] = [];
  for (const node of nodes) {
    if ("text" in node && typeof node.text === "string") {
      out.push(document.createTextNode(node.text));
    } else if ("field" in node && typeof node.field === "string") {
      out.push(document.createTextNode(asText(lookup(node.field, scopes))));
      if (!isWord(node.field) && !walk.fields.includes(node.field)) walk.fields.push(node.field);
    } else if ("section" in node && Array.isArray(node.children)) {
      if (depth >= MAX_DEPTH) continue;
      for (const scope of sectionScopes(node, scopes, walk.path)) {
        // A row's fields that are its holder's own text, as `{{#names}}{{name}}, {{/names}}`.
        out.push(...build(node.children, scope.scopes, depth + 1, { ...walk, path: scope.path }));
      }
    } else if ("element" in node && ELEMENTS.has(node.element)) {
      out.push(element(node, scopes, depth, walk.path));
    }
  }
  return out;
}

const MOTION_KEY = "data-motion-key";

/**
 * The platform's words (`say.<key>`) are no value: they key no motion, so a label of words alone
 * stays unkeyed and a language change neither rolls nor flashes a number beside one (motion.ts).
 */
const isWord = (field: string): boolean => field.startsWith("say.");

/**
 * The fields an element's template draws as its own text, in its sections too, shown or not: an
 * optional inline section (a theme's `{{#suffix}} {{suffix}}{{/suffix}}`) that comes or goes with
 * an update keeps the key, so the number beside it still rolls (#1413).
 */
function inlineFields(nodes: TreeNode[], depth: number, into: string[] = []): string[] {
  for (const node of nodes) {
    if ("field" in node && typeof node.field === "string") {
      if (!isWord(node.field) && !into.includes(node.field)) into.push(node.field);
    } else if ("section" in node && Array.isArray(node.children) && depth < MAX_DEPTH) {
      inlineFields(node.children, depth + 1, into);
    }
  }
  return into;
}

function element(
  node: { element: string; attrs: Record<string, TreeNode[]>; children: TreeNode[] },
  scopes: Scope,
  depth: number,
  path: string | null,
): HTMLElement {
  const el = document.createElement(node.element);
  for (const [name, value] of Object.entries(isObject(node.attrs) ? node.attrs : {})) {
    if (!ATTRS.has(name) || !Array.isArray(value)) continue;
    if (name === "src" && node.element !== "img") continue;
    const text = attrText(value, scopes, name === "class", depth).trim();
    if (name === "src" && !IMAGE_SRC.test(text)) continue;
    el.setAttribute(name, text);
  }
  if (!VOID.has(node.element) && Array.isArray(node.children)) {
    const walk: Walk = { path, fields: [] };
    el.append(...build(node.children, scopes, depth, walk));
    // The key the motion layer matches a value by before and after a redraw (motion.ts, #1397):
    // the row's id and the field, so no row added or gone and no equal value moves an effect.
    // A template may hold no `data-` attribute (theming.md), so a theme's never clashes with it.
    if (walk.fields.length > 0 && path !== null) {
      const fields = inlineFields(node.children, depth).join("+");
      el.setAttribute(MOTION_KEY, `${path === "" ? "" : `${path}:`}${fields}`);
    }
  }
  return el;
}

/**
 * The nodes of a template drawn for one view-model. Below it, the outermost scope holds `say`, the
 * platform's words in the screen's language (`{{say.<key>}}`, contracts/theming.md, #1606), so a
 * view's own field of that name still wins.
 */
export function renderTree(nodes: readonly TreeNode[], view: unknown): Node[] {
  return Array.isArray(nodes)
    ? build(nodes as TreeNode[], [{ say: sayScope() }, view], 0, { path: "", fields: [] })
    : [];
}
