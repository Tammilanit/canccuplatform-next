/**
 * A redraw in place that keeps what did not change (#1183, the product owner on clips 18–20: "no
 * update effect, simply a subtle change"). The drawn tree takes the fresh one's nodes, attributes
 * and text, so it ends as a fresh draw would (refillSlot), but a node the update leaves stays the
 * same node: its CSS animations run on, so a phase's entrance never plays again. A node new to the
 * tree is marked `canccu-is-new` and one whose classes changed `canccu-is-changed`, for the look
 * to move only those (a name that fades in, a voice disc that pops).
 */

export const NEW = "canccu-is-new";
export const CHANGED = "canccu-is-changed";
/**
 * Classes the clock's passes set on a node each tick (the page, card or frame on now,
 * tourney-motion.ts): kept, so a shown page is never off for a moment, which would start its
 * entrance over.
 */
const CLOCK = ["canccu-is-on"];
/** The marks this patch sets: they say what the last update did, not what the data is. */
const MARKS = [NEW, CHANGED];

/** The classes the data gives a node, without the clock's and the patch's own. */
const ownClasses = (el: Element): string =>
  [...el.classList]
    .filter((c) => !CLOCK.includes(c) && !MARKS.includes(c))
    .sort()
    .join(" ");

/** A child's kind: its tag and first class, so a row is never patched into a heading. */
const kindOf = (n: ChildNode): string =>
  n instanceof Element ? `${n.tagName} ${n.classList[0] ?? ""}` : `#${String(n.nodeType)}`;

/**
 * Which drawn child each fresh child keeps: first the same kind with the same text (a name that
 * stayed while others came or went), then the same kind in order (a row whose number changed).
 */
function match(drawn: ChildNode[], fresh: ChildNode[]): (ChildNode | null)[] {
  const used = new Set<ChildNode>();
  const take = (want: (d: ChildNode) => boolean): ChildNode | null => {
    const d = drawn.find((n) => !used.has(n) && want(n)) ?? null;
    if (d !== null) used.add(d);
    return d;
  };
  const kept = fresh.map((f) => take((d) => kindOf(d) === kindOf(f) && d.textContent === f.textContent)); // prettier-ignore
  return kept.map((k, i) => {
    const f = fresh[i];
    return k ?? (f === undefined ? null : take((d) => kindOf(d) === kindOf(f)));
  });
}

/** `drawn` takes `fresh`'s attributes, the clock's classes kept and the patch's marks set. */
function patchAttributes(drawn: Element, fresh: Element): void {
  const changed = ownClasses(drawn) !== ownClasses(fresh);
  const clock = CLOCK.filter((c) => drawn.classList.contains(c));
  // A count still counting up (tourney-motion.ts, countUps) goes on where the number is the same.
  const counted = drawn.getAttribute("data-canccu-counted");
  const keepCount = counted !== null && counted === fresh.textContent;
  for (const name of drawn.getAttributeNames())
    if (!fresh.hasAttribute(name) && !(keepCount && name === "data-canccu-counted"))
      drawn.removeAttribute(name);
  for (const name of fresh.getAttributeNames()) {
    const value = fresh.getAttribute(name) ?? "";
    if (name !== "class" && drawn.getAttribute(name) !== value) drawn.setAttribute(name, value);
  }
  const classes = [...fresh.classList, ...clock, ...(changed ? [CHANGED] : [])].join(" ");
  if (drawn.getAttribute("class") !== classes) {
    if (classes === "") drawn.removeAttribute("class");
    else drawn.setAttribute("class", classes);
  }
}

/** `parent`'s children become `fresh`'s, each kept node patched, never taken off the page. */
export function patchChildren(parent: Element, fresh: Element): void {
  const drawn = [...parent.childNodes];
  const incoming = [...fresh.childNodes];
  const kept = match(drawn, incoming);
  const keep = new Set(kept);
  for (const d of drawn) if (!keep.has(d)) d.remove();
  let at = parent.firstChild;
  for (const [i, f] of incoming.entries()) {
    const k = kept[i] ?? null;
    let node: ChildNode;
    if (k === null) {
      if (f instanceof Element) f.classList.add(NEW);
      node = f;
    } else {
      patchNode(k, f);
      node = k;
    }
    // A kept node in its place stays put: moving one restarts its animations.
    if (node === at) at = at.nextSibling;
    else parent.insertBefore(node, at);
  }
}

function patchNode(drawn: ChildNode, fresh: ChildNode): void {
  if (drawn instanceof Element && fresh instanceof Element) {
    patchAttributes(drawn, fresh);
    patchChildren(drawn, fresh);
  } else if (drawn.nodeValue !== fresh.nodeValue) {
    drawn.nodeValue = fresh.nodeValue;
  }
}
