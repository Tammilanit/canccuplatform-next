// @vitest-environment happy-dom
/**
 * "Pizza is here" on the full screen (#1184, frame r5-01): Moments' arrival carries the order's
 * names, and the player draws them as a poster: the counts and who ordered, the pickup point, the
 * names as chips with "+N more", the drain bar of its hold, the effects layer and the QR. An
 * announcement without names keeps the ordinary block.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { drawWidget, fillCountdowns } from "../player/src/widget.js";
import { effectsOf } from "../player/src/fx.js";
import { asideOf } from "../src/compose/announce.js";

const ARRIVED = {
  title: "Pizza is here",
  body: "Order 1 is at the door.",
  level: "info",
  art: { kind: "food" },
  pizza_count: 6,
  people_count: 14,
  holder_name: "Alex",
  pickup: "the info desk",
  names: [{ name: "Alex" }, { name: "Sam" }],
  names_more: "+12 more",
  drain: { at: "2026-11-21T18:05:00Z", end: "2026-11-21T18:10:00Z" },
  fx: { kinds: "confetti-sparkles-party", from: "2026-11-21T18:00:00Z" },
  qr: { image_url: "/qr.png", label: "Your order" },
};

const plain: Record<string, unknown> = { ...ARRIVED };
delete plain.names;

const draw = (view: Record<string, unknown>) =>
  drawWidget("announcement", null, { stale: false, empty: false, ...view }, [], { sound: false, nowMs: 0 }); // prettier-ignore

describe("the Pizza is here poster", () => {
  it("draws the counts, the pickup point, the names and the extra count", () => {
    const w = draw(ARRIVED);
    expect(w.querySelector(".lanstage-widget__poster-title")?.textContent).toBe("Pizza is here!");
    expect(w.querySelector(".lanstage-widget__poster-counts")?.textContent).toBe("6 pizzas for 14 people · ordered by Alex"); // prettier-ignore
    expect(w.querySelector(".lanstage-widget__poster-pickup-place")?.textContent).toBe("the info desk"); // prettier-ignore
    const chips = [...w.querySelectorAll(".lanstage-widget__poster-names li")].map((li) => li.textContent); // prettier-ignore
    expect(chips).toEqual(["Alex", "Sam"]);
    expect(w.querySelector(".lanstage-widget__poster-more")?.textContent).toBe("+12 more");
  });

  it("carries the drain bar, the effects with the party token and the QR", () => {
    const w = draw(ARRIVED);
    expect(w.querySelector(".lanstage-widget__bar")?.getAttribute("datetime")).toBe(
      ARRIVED.drain.at,
    );
    const fx = w.querySelector(".lanstage-widget__fx");
    expect(fx).not.toBeNull();
    expect(effectsOf(fx as Element)).toEqual(["confetti", "sparkles"]);
    expect(w.querySelector(".lanstage-widget__poster-qr img")).not.toBeNull();
  });

  it("keeps the effects layer free of text on the tick: it is not a countdown", () => {
    const w = draw(ARRIVED);
    w.classList.add("lanstage-is-claim");
    const fx = w.querySelector(".lanstage-widget__fx") as HTMLElement;
    fx.append(document.createElement("canvas"));
    fillCountdowns(w, Date.parse(ARRIVED.fx.from) + 90_000);
    expect(fx.textContent).toBe("");
    expect(fx.querySelector("canvas")).not.toBeNull();
  });

  it("leaves an announcement without names as the ordinary block", () => {
    const w = draw(plain);
    expect(w.querySelector(".lanstage-widget__poster")).toBeNull();
    expect(w.querySelector(".lanstage-widget__title")?.textContent).toBe("Pizza is here");
  });

  it("gets no beside-story aside, as its QR is its own", () => {
    const facts = {
      now: new Date("2026-11-21T18:00:00Z"),
      timeZone: "UTC",
      agenda: { current: [{ id: "a1", title: "Finals", visibility: "public", delay_minutes: 0, starts_at: "2026-11-21T17:30:00Z", ends_at: "2026-11-21T19:00:00Z" }], next: [] }, // prettier-ignore
    };
    const claim = (content: Record<string, unknown>) => ({ role: "full", template: "announcement", content }); // prettier-ignore
    expect(asideOf(claim(plain) as never, {} as never, facts as never)).not.toBeNull();
    expect(asideOf(claim(ARRIVED) as never, {} as never, facts as never)).toBeNull();
  });

  it("lays the poster out as a grid with chips, with no motion of its own", () => {
    const css = readFileSync(`${import.meta.dirname}/../player/src/poster.css`, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""); // prettier-ignore
    expect(css).toMatch(/\.lanstage-widget__poster\s*\{[^}]*display:\s*grid/);
    expect(css).toMatch(/\.lanstage-widget__poster-names\s*>\s*li\s*\{/);
    expect(css).not.toMatch(/animation|transition/);
  });
});
