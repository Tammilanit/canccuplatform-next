// @vitest-environment happy-dom
/**
 * A long announcement fits its box (contracts/moments.md, Templates and placeholders, E17): the
 * card's type steps down until its text fits, never below half. happy-dom lays nothing out, so the
 * test sets what the browser would measure: the text needs `need` px at full size, scaled.
 */
import { describe, expect, it } from "vitest";
import { restyled } from "../src/fit.js";
import { fitAnnouncements } from "../src/fit-text.js";

/** What the browser would measure, changeable mid-test: a new width or font reflows the text. */
interface Measure {
  box: number;
  need: number;
  width: number;
}

function card(box: number, need: number): HTMLElement {
  return measured({ box, need, width: 400 });
}

function measured(m: Measure): HTMLElement {
  const root = document.createElement("main");
  root.innerHTML =
    '<section class="lanstage-region"><div class="lanstage-widget lanstage-widget--announcement">' +
    '<p class="lanstage-widget__title">A long title</p></div></section>';
  const el = root.querySelector<HTMLElement>(".lanstage-widget--announcement") as HTMLElement;
  Object.defineProperty(el, "clientHeight", { get: () => m.box });
  Object.defineProperty(el, "clientWidth", { get: () => m.width });
  Object.defineProperty(el, "scrollHeight", {
    get: () => m.need * Number(el.style.getPropertyValue("--lanstage-fit") || "1"),
  });
  return root;
}

const fitOf = (root: HTMLElement) =>
  root
    .querySelector<HTMLElement>(".lanstage-widget--announcement")
    ?.style.getPropertyValue("--lanstage-fit");

describe("fitting an announcement to its box", () => {
  it("keeps the full size when the text fits", () => {
    const root = card(200, 180);
    fitAnnouncements(root);
    expect(fitOf(root)).toBe("1");
  });

  it("steps the type down until the text fits", () => {
    const root = card(200, 300);
    fitAnnouncements(root);
    expect(fitOf(root)).toBe("0.6");
  });

  it("never below half, and leaves a box not laid out yet alone", () => {
    const root = card(100, 1000);
    fitAnnouncements(root);
    expect(fitOf(root)).toBe("0.5");
    const hidden = card(0, 300);
    fitAnnouncements(hidden);
    expect(fitOf(hidden)).toBe("");
  });

  it("fits again when the box changes width at the same height", () => {
    const m = { box: 200, need: 300, width: 400 };
    const root = measured(m);
    fitAnnouncements(root);
    expect(fitOf(root)).toBe("0.6");
    // Wider, the same text takes fewer lines.
    m.width = 800;
    m.need = 180;
    fitAnnouncements(root);
    expect(fitOf(root)).toBe("1");
  });

  it("fits again when a web font finishes loading after the first measure", () => {
    const fonts = new EventTarget();
    Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
    try {
      const m = { box: 200, need: 300, width: 400 };
      const root = measured(m);
      fitAnnouncements(root);
      expect(fitOf(root)).toBe("0.6");
      // The fallback font was measured; the theme's narrower font now needs less room.
      m.need = 180;
      fonts.dispatchEvent(new Event("loadingdone"));
      fitAnnouncements(root);
      expect(fitOf(root)).toBe("1");
    } finally {
      Reflect.deleteProperty(document, "fonts");
    }
  });
  // #900 C: the Studio's preview swaps the look's sheets while its fonts are already loaded, so
  // no font event comes; the box measured under the old sheets kept a size that clipped its text.
  it("fits again when the look's style sheets change, with no font loading", () => {
    const m = { box: 200, need: 180, width: 400 };
    const root = measured(m);
    fitAnnouncements(root);
    expect(fitOf(root)).toBe("1");
    // The new sheets set a larger type: the same text now needs more room.
    m.need = 300;
    fitAnnouncements(root);
    expect(fitOf(root)).toBe("1");
    restyled();
    fitAnnouncements(root);
    expect(fitOf(root)).toBe("0.6");
  });
});

// #983: in Portrait's hero the label and "Posted just now" stood on the card's border, the text
// too tall for the box at the last step and the PO's floors.
describe("an announcement too tall at its last step", () => {
  /** A card whose text needs `m.need` px at full size, and its details line 60 px more. */
  function withDetails(m: { box: number; need: number }): HTMLElement {
    const root = document.createElement("main");
    root.innerHTML =
      '<section class="lanstage-region"><div class="lanstage-widget lanstage-widget--announcement">' +
      '<p class="lanstage-widget__title">A long title</p><p class="lanstage-widget__details">Posted just now</p></div></section>';
    const el = root.querySelector<HTMLElement>(".lanstage-widget--announcement") as HTMLElement;
    const fit = () => Number(el.style.getPropertyValue("--lanstage-fit") || "1");
    Object.defineProperty(el, "clientHeight", { get: () => m.box });
    Object.defineProperty(el, "clientWidth", { get: () => 400 });
    Object.defineProperty(el, "scrollHeight", {
      get: () => m.need * fit() + (el.hasAttribute("data-no-details") ? 0 : 60),
    });
    return root;
  }
  const cardOf = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(".lanstage-widget--announcement") as HTMLElement;

  it("drops its details line and fits again, at the largest step that then fits", () => {
    const root = withDetails({ box: 200, need: 360 });
    fitAnnouncements(root);
    expect(cardOf(root).hasAttribute("data-no-details")).toBe(true);
    expect(fitOf(root)).toBe("0.5");
    const roomier = withDetails({ box: 230, need: 360 });
    fitAnnouncements(roomier);
    expect(cardOf(roomier).hasAttribute("data-no-details")).toBe(true);
    expect(fitOf(roomier)).toBe("0.6");
  });

  it("keeps the details line while a step fits with it, and gets it back when the text shrinks", () => {
    const root = withDetails({ box: 200, need: 200 });
    fitAnnouncements(root);
    expect(cardOf(root).hasAttribute("data-no-details")).toBe(false);
    expect(fitOf(root)).toBe("0.6");
    const m = { box: 200, need: 360 };
    const shrinking = withDetails(m);
    fitAnnouncements(shrinking);
    expect(cardOf(shrinking).hasAttribute("data-no-details")).toBe(true);
    (cardOf(shrinking).querySelector(".lanstage-widget__title") as HTMLElement).textContent =
      "Short";
    m.need = 100;
    fitAnnouncements(shrinking);
    expect(cardOf(shrinking).hasAttribute("data-no-details")).toBe(false);
    expect(fitOf(shrinking)).toBe("1");
  });
});

describe("fitting a storyboard step in the hero (#625)", () => {
  /** A claimed step of `type` whose words need `wide` px across at full size in a 500 px box. */
  function step(type: string, wide: number, claim = true): HTMLElement {
    const root = document.createElement("main");
    root.innerHTML = `<section class="lanstage-region"><div class="lanstage-widget lanstage-widget--${type}${claim ? " lanstage-is-claim" : ""}"><p class="lanstage-widget__big">Starting</p></div></section>`;
    const el = root.querySelector<HTMLElement>(".lanstage-widget") as HTMLElement;
    const fit = () => Number(el.style.getPropertyValue("--lanstage-fit") || "1");
    Object.defineProperty(el, "clientHeight", { get: () => 400 });
    Object.defineProperty(el, "scrollHeight", { get: () => 300 * fit() });
    Object.defineProperty(el, "clientWidth", { get: () => 500 });
    Object.defineProperty(el, "scrollWidth", { get: () => Math.max(500, wide * fit()) });
    return root;
  }
  const fitIn = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(".lanstage-widget")?.style.getPropertyValue("--lanstage-fit");

  it("steps a sting, a card, a countdown, a QR or a crew photo down while a word runs out across", () => {
    for (const type of ["sting", "title_card", "countdown", "qr", "photo"]) {
      const root = step(type, 800);
      fitAnnouncements(root);
      expect(fitIn(root), type).toBe("0.6");
    }
  });

  it("leaves the rotation's own widgets alone: only a claim's step is fitted", () => {
    for (const type of ["sting", "title_card", "qr", "photo"]) {
      const root = step(type, 800, false);
      fitAnnouncements(root);
      expect(fitIn(root), type).toBe("");
    }
  });

  // #980: a rotation's countdown and hot game are sized to their box, so a wide display font steps
  // them down as a claim's step is.
  it("steps a rotation's countdown or hot game down while a word runs out across", () => {
    for (const type of ["countdown", "hot_game"]) {
      const root = step(type, 800, false);
      fitAnnouncements(root);
      expect(fitIn(root), type).toBe("0.6");
    }
  });
});

// #775: the food box's status ran off its slot with a long pickup note.
describe("fitting the food box to its slot", () => {
  /** The food box in a region of `role`, whose text needs `need` px down at full size in 300. */
  function box(role: string, need: number): HTMLElement {
    const root = document.createElement("main");
    root.innerHTML = `<section class="lanstage-region" data-role="${role}"><div class="lanstage-widget lanstage-widget--food_status"><p class="lanstage-widget__row">Pizza is here</p></div></section>`;
    const el = root.querySelector<HTMLElement>(".lanstage-widget") as HTMLElement;
    const fit = () => Number(el.style.getPropertyValue("--lanstage-fit") || "1");
    Object.defineProperty(el, "clientHeight", { get: () => 300 });
    Object.defineProperty(el, "scrollHeight", { get: () => need * fit() });
    Object.defineProperty(el, "clientWidth", { get: () => 300 });
    Object.defineProperty(el, "scrollWidth", { get: () => 300 });
    return root;
  }
  const fitIn = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(".lanstage-widget")?.style.getPropertyValue("--lanstage-fit");

  it("steps the box down while its text runs off the foot, claimed or not", () => {
    const root = box("venue_rail", 400);
    fitAnnouncements(root);
    expect(fitIn(root)).toBe("0.72");
  });

  it("leaves the ticker's one line alone: it runs along the edge, as the ticker's own", () => {
    const root = box("ticker", 400);
    fitAnnouncements(root);
    expect(fitIn(root)).toBe("");
  });
});
