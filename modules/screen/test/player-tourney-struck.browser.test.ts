/// <reference lib="dom" />
/**
 * A cancelled session in now and next (#1495, drawing 11 panel 7), as Chromium draws it: only its
 * name and time are struck through, in the muted tone; "cancelled" is not, in the tone the
 * countdown's struck line gives it.
 */
import { afterAll, describe, expect, it } from "vitest";
import { entry, inBox, start, stop } from "./box-fill-kit.js";

const browser = await start();
afterAll(stop);

const row = (name: string, state: string, at: string) => ({ id: name, name, state, starts_at: at, starts_text: at.slice(11, 16), ends_text: null, location: null, delay_minutes: 0 }); // prettier-ignore
const NOW_NEXT = entry("agenda_now", {
  title: "Now and next",
  heading: "Coming next",
  items: [row("Space Duel Heat 3", "cancelled", "2026-11-21T18:15:00Z"), row("Tower Siege Heat 4", "next", "2026-11-21T19:10:00Z")], // prettier-ignore
  later: [],
});
const COUNTDOWN = entry("countdown", {
  label: "Tower Siege Heat 4",
  target_at: "2026-11-21T19:10:00Z",
  struck: { label: "Space Duel Heat 3", state: "cancelled", state_text: "cancelled" },
});

/** Each part's struck line and colour: `sel` under the shown widget of the rail. */
const looks = (sel: string[]) =>
  sel.map((s) => {
    const el = document.querySelector(`.lanstage-region--rail .lanstage-widget.lanstage-is-active ${s}`); // prettier-ignore
    if (el === null) return [s, null];
    const cs = getComputedStyle(el);
    return [s, cs.textDecorationLine, cs.color];
  });

describe.skipIf(browser === undefined)("a cancelled row", { timeout: 120_000 }, () => {
  it("strikes the name and time only, muted, and says cancelled in the countdown's tone", async () => {
    const parts = [".lanstage-widget__row--cancelled", ".lanstage-widget__row--cancelled .lanstage-widget__name", ".lanstage-widget__row--cancelled .lanstage-widget__starts", ".lanstage-widget__row--cancelled .lanstage-widget__state"]; // prettier-ignore
    const row = await inBox("Pulse rail", { entry: NOW_NEXT }, (page) => page.evaluate(looks, parts)); // prettier-ignore
    const line = await inBox("Pulse rail", { entry: COUNTDOWN }, (page) => page.evaluate(looks, [".lanstage-widget__struck-name", ".lanstage-widget__struck-state"])); // prettier-ignore
    const [li, name, starts, state] = row;
    expect(li?.[1]).toBe("none");
    expect(name?.[1]).toBe("line-through");
    expect(starts?.[1]).toBe("line-through");
    expect(state?.[1]).toBe("none");
    expect(name?.[2]).toBe(line[0]?.[2]);
    expect(state?.[2]).toBe(line[1]?.[2]);
  });
});
