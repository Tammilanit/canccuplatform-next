// A reading of a stylesheet for the traps screen.css has fallen into (#994; the README's "Editing
// screen.css"). Not a CSS parser: enough of one for the player's own sheets, which hold no braces
// or semicolons inside strings or url()s that this walk would misread (it skips both anyway).

export interface Declaration {
  text: string;
  /** The preludes of the blocks around it, outermost first: `@layer …`, `@supports …`, selectors. */
  within: string[];
}

export interface Walk {
  declarations: Declaration[];
  /** Every selector of every style rule, one per comma-separated entry. */
  selectors: string[];
}

export interface Finding {
  selector: string;
  declaration: string;
}

export function cssWalk(css: string): Walk {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  const declarations: Declaration[] = [];
  const selectors: string[] = [];
  const stack: string[] = [];
  let buffer = "";
  let parens = 0;
  const flush = () => {
    const declaration = buffer.trim();
    if (declaration) declarations.push({ text: declaration, within: [...stack] });
    buffer = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (c === '"' || c === "'") {
      const end = text.indexOf(c, i + 1);
      buffer += text.slice(i, end < 0 ? undefined : end + 1);
      i = end < 0 ? text.length : end;
    } else if (c === "(") {
      parens++;
      buffer += c;
    } else if (c === ")") {
      parens--;
      buffer += c;
    } else if (parens > 0) {
      buffer += c;
    } else if (c === "{") {
      const prelude = buffer.trim().replace(/\s+/g, " ");
      if (!prelude.startsWith("@")) selectors.push(...splitTopLevel(prelude, ","));
      stack.push(prelude);
      buffer = "";
    } else if (c === ";") {
      flush();
    } else if (c === "}") {
      flush();
      stack.pop();
    } else {
      buffer += c;
    }
  }
  return { declarations, selectors };
}

/**
 * A `color-mix()` the browser may not know (#832): a declaration holding `var()` cannot be dropped
 * at parse time, so an older kiosk keeps it and draws the box with no background. It belongs
 * inside `@supports (… color-mix(…))`, after a solid fallback outside.
 */
export function colorMixOutsideSupports(css: string): Finding[] {
  return cssWalk(css)
    .declarations.filter((d) => d.text.includes("color-mix("))
    .filter((d) => !d.within.some((p) => /^@supports\b/.test(p) && p.includes("color-mix(")))
    .map((d) => ({ selector: d.within.at(-1) ?? "", declaration: d.text }));
}

/**
 * A slot's fade that reaches any child of the card (#988): the card's art sits among its children,
 * so a rule that fades them all fades the art too. A selector whose compound after a slot matches
 * any element must exclude `.lanstage-widget__art`; one that names its child is left alone.
 */
export function fadeSelectorsHidingArt(css: string): string[] {
  return cssWalk(css).selectors.filter((selector) => {
    const parts = compounds(selector);
    return parts.some((part, i) => {
      if (!/\.lanstage-slot--[\w-]+(?![\w-])/.test(withoutPseudos(part))) return false;
      const combinator = parts[i + 1];
      const child = parts[i + 2];
      if ((combinator !== ">" && combinator !== " ") || child === undefined) return false;
      return matchesAnyElement(child) && !excludesArt(child);
    });
  });
}

/** The selector's compounds with the combinators between them (" " for a descendant). */
function compounds(selector: string): string[] {
  const out: string[] = [];
  let current = "";
  let parens = 0;
  let pending: string | undefined;
  const push = () => {
    if (!current) return;
    if (out.length > 0) out.push(pending ?? " ");
    out.push(current);
    current = "";
    pending = undefined;
  };
  for (const c of selector) {
    if (c === "(") parens++;
    if (c === ")") parens--;
    if (parens === 0 && /[\s>+~]/.test(c)) {
      push();
      if (c !== " " && !/\s/.test(c)) pending = c;
      continue;
    }
    current += c;
  }
  push();
  return out;
}

function splitTopLevel(text: string, separator: string): string[] {
  const out: string[] = [];
  let current = "";
  let parens = 0;
  for (const c of text) {
    if (c === "(") parens++;
    if (c === ")") parens--;
    if (parens === 0 && c === separator) {
      out.push(current.trim());
      current = "";
    } else {
      current += c;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/** The compound without its pseudo-classes and pseudo-elements, and what their parentheses hold. */
function withoutPseudos(compound: string): string {
  let out = "";
  let parens = 0;
  for (const c of compound) {
    if (c === "(") parens++;
    else if (c === ")") parens--;
    else if (parens === 0) out += c;
  }
  return out.replace(/::?[\w-]+/g, "");
}

/** No type, class, id or attribute outside a pseudo-class: the compound matches any element. */
function matchesAnyElement(compound: string): boolean {
  return /^\*?$/.test(withoutPseudos(compound));
}

function excludesArt(compound: string): boolean {
  return [...compound.matchAll(/:not\(([^)]*)\)/g)].some((m) =>
    splitTopLevel(m[1] ?? "", ",").includes(".lanstage-widget__art"),
  );
}
