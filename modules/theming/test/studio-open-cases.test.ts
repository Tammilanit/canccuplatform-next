/**
 * The four cases PR #938's review left open (#958), each replayed on the simulated page
 * (studio-sim.ts) with the real page scripts: a held click that stays armed, a held Publish whose
 * redrawn copy lost `data-needs-preview`, "Saved" on the `unread` path while a form is unsent, and a
 * failed refresh that reloads over an unsent form.
 */
import { afterEach, describe, expect, it } from "vitest";
import { World } from "./studio-sim.js";
import type { Fault } from "./studio-sim.js";
import { PUBLISHED_CSS } from "./studio-sim-server.js";
import type { Kind } from "./studio-sim-server.js";

let world: World | undefined;
afterEach(async () => {
  await world?.close();
  world = undefined;
});

/** Every request answers in 20 ms unless `special` says otherwise for it. */
function open(
  kind: Kind,
  css: string,
  special: (method: string, url: string) => Partial<Fault> | undefined = () => undefined,
): World {
  world = new World({
    kind,
    css,
    faults: (method, url) => ({ kind: "ok", arrive: 10, answer: 20, ...special(method, url) }),
    previews: () => 50,
  });
  return world;
}
const at = (w: World, ms: number, fn: () => void): void => void w.clock.setTimeout(fn, ms);
/** Runs the clock out; `each` is checked after every step. */
async function runOut(w: World, each: () => void = () => undefined): Promise<void> {
  while (await w.clock.step()) each();
}
const isPage = (method: string, url: string): boolean =>
  method === "GET" && url.includes("/theming/studio/");

describe("#938's open cases", () => {
  it("drops a held Publish its run leaves off, so a later save does not fire it (studio.js:279)", async () => {
    const w = open("advanced", PUBLISHED_CSS, (method) =>
      method === "PATCH" ? { arrive: 300, answer: 500 } : undefined,
    );
    at(w, 0, () => {
      w.set("colors.surface", "#12ab34");
    });
    // The save runs from 400 to 900 ms; Publish is clicked meanwhile and held.
    at(w, 600, () => {
      expect(w.click('[data-action="publish"]')).toBe(true);
    });
    // The save leaves the draft with an error: the redrawn Publish is off, not held for a preview.
    at(w, 650, () => {
      w.server.errors = true;
    });
    // Much later the error is put right by another save, which turns Publish on again.
    at(w, 3000, () => {
      w.server.errors = false;
    });
    at(w, 3100, () => {
      w.set("sizes.gap", "12");
    });
    await runOut(w);
    expect(w.server.d.tokens["sizes.gap"]).toBe("12px");
    expect(w.server.published).toEqual([]);
    expect(w.dead).toBe(false);
  });

  it("runs a held Publish whose redrawn copy no longer waits for the preview (studio.js:171)", async () => {
    const w = open("advanced", "/* own */", (method) =>
      method === "PUT" ? { arrive: 200, answer: 400 } : undefined,
    );
    // The previews let Publish go at 50 ms; the editor then puts the published CSS back.
    at(w, 100, () => {
      w.saveCss(PUBLISHED_CSS);
    });
    at(w, 200, () => {
      expect(w.click('[data-action="publish"]')).toBe(true);
    });
    await runOut(w);
    expect(w.server.d.css).toBe(PUBLISHED_CSS);
    expect(w.server.published).toHaveLength(1);
  });

  it("never says Saved on the unread path while a form changed during the save is unsent (studio.js:262)", async () => {
    let pages = 0;
    const w = open("yours", PUBLISHED_CSS, (method, url) =>
      isPage(method, url) && (pages += 1) === 1
        ? { kind: "bodyless", arrive: 300, answer: 600 }
        : undefined,
    );
    at(w, 0, () => {
      w.choose("roundness", "round");
    });
    // Moved while the save's refresh is read; its own 400 ms pass before the read fails.
    at(w, 500, () => {
      w.set("box_opacity", "0.6");
    });
    const said: string[] = [];
    await runOut(w, () => {
      if (w.server.d.brand.box_opacity !== 0.6 && w.clock.now >= 500) said.push(w.label);
    });
    expect(said).not.toContain("Saved");
    expect(w.server.d.brand).toMatchObject({ roundness: "round", box_opacity: 0.6 });
  });

  it.each(["down", "error"] as const)(
    "keeps a form changed during the save when the refresh fails (%s), and saves it (studio-live.js:189)",
    async (kind) => {
      let pages = 0;
      const w = open("yours", PUBLISHED_CSS, (method, url) =>
        isPage(method, url) && (pages += 1) === 1 ? { kind, arrive: 300, answer: 600 } : undefined,
      );
      at(w, 0, () => {
        w.choose("roundness", "round");
      });
      at(w, 500, () => {
        w.set("box_opacity", "0.6");
      });
      await runOut(w);
      expect(w.dead).toBe(false);
      expect(w.server.d.brand).toMatchObject({ roundness: "round", box_opacity: 0.6 });
      expect(w.label).toBe("Saved");
    },
  );
});

describe("#963's review findings", () => {
  const puts = (w: World, route: string): number =>
    w.log.filter((line) => line.includes(`→ PUT ${route}`)).length;

  it("does not fire a Reset that failed when a later save goes through", async () => {
    const w = open("yours", PUBLISHED_CSS, (method, url) =>
      method === "PUT" && url.includes("/draft/preset") ? { kind: "error" } : undefined,
    );
    w.doc.body.insertAdjacentHTML(
      "beforeend",
      '<button type="button" data-action="preset" data-preset="calm" data-scheme="dark">Reset</button>',
    );
    at(w, 0, () => {
      expect(w.click('[data-action="preset"]')).toBe(true);
    });
    // The look failed and the person backed out of it; a colour is changed afterwards.
    at(w, 300, () => {
      w.set("box_opacity", "0.6");
    });
    await runOut(w);
    expect(w.server.d.brand.box_opacity).toBe(0.6);
    expect(puts(w, "/api/theming/draft/preset")).toBe(1);
    expect(w.dead).toBe(false);
  });

  it("replays a held 'Use the system font' on the font it was clicked for", async () => {
    const w = open("advanced", PUBLISHED_CSS);
    w.server.d.tokens["fonts.heading"] = "Heading Font";
    w.server.d.body = "Body Font";
    at(w, 0, () => {
      w.set("colors.surface", "#12ab34");
    });
    // The save runs from 400 ms; the click on the second button is held, and the refresh draws
    // the buttons again.
    at(w, 410, () => {
      expect(w.click('[data-action="font-system"]', 1)).toBe(true);
    });
    await runOut(w);
    expect(w.server.d.body).toBe("");
    expect(w.server.d.tokens["fonts.heading"]).toBe("Heading Font");
  });

  it("sends a form changed after a held new-file Save before that Save reloads", async () => {
    const w = open("advanced", PUBLISHED_CSS);
    w.doc.querySelector('form[data-action="editor"]')?.setAttribute("data-listed", "0");
    at(w, 0, () => {
      w.set("colors.surface", "#12ab34");
    });
    at(w, 410, () => {
      w.doc.querySelector<HTMLFormElement>('form[data-action="editor"]')?.requestSubmit();
    });
    at(w, 415, () => {
      w.set("sizes.gap", "12");
    });
    let sentBeforeReload = false;
    w.hooks.reload = () => {
      sentBeforeReload = w.server.d.tokens["sizes.gap"] === "12px";
    };
    await runOut(w);
    expect(sentBeforeReload).toBe(true);
  });
});
