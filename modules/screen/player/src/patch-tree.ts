/**
 * A redraw in place that keeps what did not change (#1183, the product owner on clips 18–20: "no
 * update effect, simply a subtle change"). The drawn tree takes the fresh one's nodes, attributes
 * and text, so it ends as a fresh draw would (refillSlot), but a node the update leaves stays the
 * same node: its CSS animations run on, so a phase's entrance never plays again. A node new to the
 * tree is marked `lanstage-is-new`, and keeps the mark, and one whose classes changed
 * `lanstage-is-changed` (`lanstage-is-changed-again` when it changes at the next update too), for the look to move only those (a name that fades in, a voice disc that
 * pops).
 */

export const NEW = "lanstage-is-new";
export const CHANGED = "lanstage-is-changed";
export const CHANGED_AGAIN = "lanstage-is-changed-again";
/**
 * Classes the clock's passes set on a node each tick (the page, card or frame on now,
 * tourney-motion.ts): kept, so a shown page is never off for a moment, which would start its
 * entrance over.
 */
const CLOCK = ["lanstage-is-on"];
/** The marks this patch sets: they say what an update did, not what the data is. */
const MARKS = [NEW, CHANGED, CHANGED_AGAIN];

/**
 * The classes the data gives a node: without the clock's, the patch's marks and the motion
 * layer's effects (`lanstage-fx`, `lanstage-fx--roll` on a number still rolling, motion.ts), so a
 * second update inside a roll is no change of class, and never counts the number up from 0.
 */
const dataClasses = (el: Element): string[] =>
  [...el.classList].filter(
    (c) => !CLOCK.includes(c) && !MARKS.includes(c) && !c.startsWith("lanstage-fx"),
  );

const ownClasses = (el: Element): string => dataClasses(el).sort().join(" ");

/**
 * A child's kind: its tag and first class, so a row is never patched into a heading. The class is
 * the data's: a classless node an update brought, marked `lanstage-is-new`, is the same kind as
 * its fresh copy, so it is kept rather than faded in again at every later update.
 */
const kindOf = (n: ChildNode): string =>
  n instanceof Element ? `${n.tagName} ${dataClasses(n)[0] ?? ""}` : `#${String(n.nodeType)}`;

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

const COUNTED = "data-lanstage-counted";

/**
 * `drawn` takes `fresh`'s attributes, the clock's classes and `lanstage-is-new` kept and
 * `lanstage-is-changed` set; whether its own classes changed. A number the phase counted up (tourney-motion.ts, countUps) stays
 * counted while no class above it changed: a new value is given at once and the motion layer rolls
 * it from the old (motion.ts), as Right now's numbers, never counting up from 0 again (#1183, the
 * lead's clips 18 and 19). Under a changed class (the tournament's root takes the phase's) it is
 * the new phase's entrance, and counts up.
 */
function patchAttributes(drawn: Element, fresh: Element, entered: boolean): boolean {
  const changed = ownClasses(drawn) !== ownClasses(fresh);
  // A node an update brought keeps its mark: without it the look's entrance for a first draw (the
  // team cards' deal, tourney-quiet.css) would play on it at the next update.
  const kept = [...CLOCK, NEW].filter((c) => drawn.classList.contains(c));
  const counted = drawn.hasAttribute(COUNTED) && !entered && !changed;
  for (const name of drawn.getAttributeNames())
    if (!fresh.hasAttribute(name) && !(counted && name === COUNTED)) drawn.removeAttribute(name);
  for (const name of fresh.getAttributeNames()) {
    const value = fresh.getAttribute(name) ?? "";
    if (name !== "class" && drawn.getAttribute(name) !== value) drawn.setAttribute(name, value);
  }
  // The number it is given: a count still running for the old one stops (countUps).
  if (counted) drawn.setAttribute(COUNTED, fresh.textContent);
  // Changed again at the next update: the other mark, whose pop is another animation's name, as
  // the same name kept would never start over (tourney-quiet.css).
  const mark = drawn.classList.contains(CHANGED) ? CHANGED_AGAIN : CHANGED;
  const classes = [...fresh.classList, ...kept, ...(changed ? [mark] : [])].join(" ");
  if (drawn.getAttribute("class") !== classes) {
    if (classes === "") drawn.removeAttribute("class");
    else drawn.setAttribute("class", classes);
  }
  return changed;
}

/** The motion's layers in a box (motion.ts): the screen's own, never the data's. */
const isLayer = (n: ChildNode): boolean =>
  n instanceof Element && n.classList.contains("lanstage-fx-layer");

/**
 * `parent`'s children become `fresh`'s, each kept node patched, never taken off the page. The
 * motion's layers stay as they are: the countdown's tracing border runs on rather than start its
 * turn again (#1183, the lead's clips 18 and 19); the data's nodes go before them.
 */
export function patchChildren(parent: Element, fresh: Element, entered = false): void {
  const drawn = [...parent.childNodes].filter((n) => !isLayer(n));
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
      patchNode(k, f, entered);
      node = k;
    }
    // A kept node in its place stays put: moving one restarts its animations.
    if (node === at) at = at.nextSibling;
    else parent.insertBefore(node, at);
  }
}

function patchNode(drawn: ChildNode, fresh: ChildNode, entered: boolean): void {
  if (drawn instanceof Element && fresh instanceof Element) {
    const changed = patchAttributes(drawn, fresh, entered);
    patchChildren(drawn, fresh, entered || changed);
  } else if (drawn.nodeValue !== fresh.nodeValue) {
    drawn.nodeValue = fresh.nodeValue;
  }
}
