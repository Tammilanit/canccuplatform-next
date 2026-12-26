// @vitest-environment happy-dom
/**
 * A milestone full screen's names stepping down (#1585), against a small stubbed layout: no fit is
 * kept from a box still entering (its transform moves the tiles against the ticker), and the label
 * steps only for its own lines, not for a tile that has yet to step (#1644).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fitMilestoneNames } from "../src/name-steps.js";

const FRAME_PX = 16;
const rect = (top: number, bottom: number) =>
  ({ top, bottom, left: 0, right: 1000, width: 1000, height: bottom - top }) as DOMRect;
const sizeOf = (el: HTMLElement) => parseFloat(el.style.fontSize) || FRAME_PX;

/**
 * The full screen at 1000 px high, no padding: the label takes two lines at the frame's size and
 * one below it; the tile's name takes two lines at any size, and its tile ends past the box's foot
 * at the frame's size only.
 */
function mount() {
  const region = document.createElement("section");
  region.className = "lanstage-region";
  region.dataset.role = "full";
  const box = document.createElement("div");
  box.className = "lanstage-widget lanstage-widget--milestone";
  box.style.paddingBottom = "0px";
  box.innerHTML =
    '<p class="lanstage-widget__label">of us in A Long Game</p>' +
    '<ul class="lanstage-widget__tiles"><li><strong>A Long Game</strong></li></ul>';
  region.append(box);
  document.body.append(region);
  const label = box.querySelector<HTMLElement>(".lanstage-widget__label") as HTMLElement;
  const tile = box.querySelector<HTMLElement>("li") as HTMLElement;
  const name = box.querySelector<HTMLElement>("strong") as HTMLElement;
  for (const [el, h] of [
    [box, 1000],
    [label, 100],
    [tile, 300],
    [name, 100],
  ] as const) {
    Object.defineProperty(el, "clientHeight", { value: h, configurable: true });
    Object.defineProperty(el, "clientWidth", { value: 1000, configurable: true });
    Object.defineProperty(el, "offsetHeight", { value: h, configurable: true });
  }
  box.getBoundingClientRect = () => rect(0, 1000);
  label.getBoundingClientRect = () => rect(0, 100);
  name.getBoundingClientRect = () => rect(800, 900);
  tile.getBoundingClientRect = () => rect(750, sizeOf(name) >= FRAME_PX ? 1100 : 950);
  vi.spyOn(document, "createRange").mockImplementation(() => {
    let node: HTMLElement | null = null;
    return {
      selectNodeContents: (n: Node) => {
        node = n as HTMLElement;
      },
      getClientRects: () => {
        if (node === null) return [];
        const lines = node === label && sizeOf(label) < FRAME_PX ? 1 : 2;
        return Array.from({ length: lines }, (_, i) => rect(i * 40, i * 40 + 40));
      },
    } as unknown as Range;
  });
  return { box, label, name };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("a milestone full screen's names", () => {
  it("keeps no fit measured while the box is still entering", () => {
    const { box } = mount();
    box.classList.add("lanstage-slot--in");
    fitMilestoneNames(document);
    expect(box.dataset.namesFit).toBeUndefined();
    box.classList.remove("lanstage-slot--in");
    fitMilestoneNames(document);
    expect(box.dataset.namesFit).toBeDefined();
  });

  it("keeps no fit measured while the box's entrance transform still runs", () => {
    // After lanstage-slot--in goes, the slot's transform transitions back over 1.2 s or more
    // (screen.css), and a step's rise or slide animates it too: the tiles are not at rest yet.
    const { box } = mount();
    for (const moving of ["matrix(1, 0, 0, 1, 0, 12.5)", "matrix(0.97, 0, 0, 0.97, 0, 0)"]) {
      box.style.transform = moving;
      fitMilestoneNames(document);
      expect(box.dataset.namesFit, moving).toBeUndefined();
    }
    box.style.transform = "matrix(1, 0, 0, 1, 0, 0)";
    fitMilestoneNames(document);
    expect(box.dataset.namesFit).toBeDefined();
  });

  it("fits the names as soon as the box's move ends, not a tick later", async () => {
    const { box } = mount();
    let end = () => {};
    const finished = new Promise<void>((resolve) => {
      end = resolve;
    });
    const move = {
      playState: "running",
      effect: { getComputedTiming: () => ({ endTime: 1800 }) },
      finished,
    } as unknown as Animation;
    box.getAnimations = () => [move];
    box.style.transform = "matrix(1, 0, 0, 1, 0, 12.5)";
    fitMilestoneNames(document);
    fitMilestoneNames(document);
    expect(box.dataset.namesFit).toBeUndefined();
    box.style.transform = "none";
    box.getAnimations = () => [];
    end();
    await vi.waitFor(() => {
      expect(box.dataset.namesFit).toBeDefined();
    });
  });

  it("steps the tile's name for the foot, and leaves the label at the frame's size", () => {
    const { box, label, name } = mount();
    fitMilestoneNames(document);
    expect(box.dataset.namesFit).toBeDefined();
    expect(sizeOf(name)).toBeLessThan(FRAME_PX);
    expect(label.style.fontSize).toBe("");
  });
});
