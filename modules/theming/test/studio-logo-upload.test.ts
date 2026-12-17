/**
 * Make it yours's logo (#972): a logo whose upload gets no good answer stays picked, says why and
 * goes with the next save; one the server or the page refuses is taken out, so it does not block
 * every later change. Replayed on the simulated page (studio-sim.ts) with the real page scripts.
 */
import { afterEach, describe, expect, it } from "vitest";
import { World } from "./studio-sim.js";
import type { Fault } from "./studio-sim.js";
import { REFUSED } from "./studio-sim-server.js";

let world: World | undefined;
afterEach(async () => {
  await world?.close();
  world = undefined;
});

const isUpload = (method: string, url: string): boolean =>
  method === "PUT" && url.includes("/api/theming/draft/file");

/** Make it yours, every answer in 20 ms; the first logo upload goes as `first` says. */
function open(first: Fault["kind"]): World {
  let uploads = 0;
  world = new World({
    kind: "yours",
    faults: (method, url) => {
      const kind = isUpload(method, url) && (uploads += 1) === 1 ? first : "ok";
      return { kind, arrive: 10, answer: 20 };
    },
    previews: () => 50,
  });
  return world;
}
const at = (w: World, ms: number, fn: () => void): void => void w.clock.setTimeout(fn, ms);
async function runOut(w: World): Promise<void> {
  while (await w.clock.step());
}

describe("Make it yours's logo upload", () => {
  it.each([
    ["a 500", "error", "The server failed."],
    ["a network failure", "down", "Failed to fetch"],
  ] as const)(
    "keeps a logo whose upload got %s, says why and sends it again",
    async (_, kind, why) => {
      const w = open(kind);
      at(w, 0, () => {
        w.pickLogo("logo.png", "the logo's bytes");
      });
      await runOut(w);
      // Not stored, and nothing claims it was: the file is still picked for the next save.
      expect(w.server.d.brand.logo).toBe("");
      expect(w.server.files.size).toBe(0);
      expect(w.logoPicked).toBe("logo.png");
      expect(w.label).not.toBe("Saved");
      expect(w.notice).toContain(why);

      // The next change sends the logo with the brand.
      at(w, 0, () => {
        w.choose("roundness", "round");
      });
      await runOut(w);
      expect(w.server.files.get("images/logo.png")).toBe("the logo's bytes");
      expect(w.server.d.brand).toMatchObject({ logo: "images/logo.png", roundness: "round" });
      expect(w.logoPicked).toBeUndefined();
      expect(w.label).toBe("Saved");
    },
  );

  it("takes a file the page refuses out, so the next change saves", async () => {
    const w = open("ok");
    at(w, 0, () => {
      w.pickLogo("logo.gif", "not a logo");
    });
    await runOut(w);
    expect(w.notice).toContain("The logo must be a PNG, JPEG, WebP or SVG file.");
    expect(w.logoPicked).toBeUndefined();

    at(w, 0, () => {
      w.choose("roundness", "pill");
    });
    await runOut(w);
    expect(w.server.d.brand.roundness).toBe("pill");
    expect(w.server.files.size).toBe(0);
    expect(w.label).toBe("Saved");
  });

  it("sends no Reset clicked while the forms ahead of it failed to save", async () => {
    let presets = 0;
    let uploads = 0;
    const w = (world = new World({
      kind: "yours",
      faults: (method, url) => {
        if (method === "PUT" && url.includes("/api/theming/draft/preset")) presets += 1;
        const kind = isUpload(method, url) && (uploads += 1) === 1 ? "error" : "ok";
        return { kind, arrive: 10, answer: 20 };
      },
      previews: () => 50,
    }));
    at(w, 0, () => {
      w.pickLogo("logo.png", "the logo's bytes");
    });
    at(w, 200, () => {
      // The brand form is unsaved, so Reset waits behind it; the brand save fails again.
      w.click("[data-preset]");
    });
    await runOut(w);
    expect(presets).toBe(0);

    // The person backed out of the dialog; a later edit saves and must not bring the click back.
    at(w, 0, () => {
      w.choose("roundness", "round");
    });
    await runOut(w);
    expect(presets).toBe(0);
    expect(w.server.d.brand.roundness).toBe("round");
  });

  it("keeps the version a refused logo left when taking it out fails, so the next change saves", async () => {
    // #1258: the refused file was stored (a new version) and its DELETE got a 500; the page must
    // still name that version, not read it as another organiser's change.
    let deletes = 0;
    const w = (world = new World({
      kind: "yours",
      faults: (method, url) => {
        const cleanup = method === "DELETE" && url.includes("/api/theming/draft/file");
        return { kind: cleanup && (deletes += 1) === 1 ? "error" : "ok", arrive: 10, answer: 20 };
      },
      previews: () => 50,
    }));
    at(w, 0, () => {
      w.pickLogo("logo.png", REFUSED);
    });
    await runOut(w);
    expect(w.label).not.toBe("Saved");

    // The logo is still picked, so the next change sends it again: refused again and taken out,
    // which says why, never that another organiser changed the draft.
    at(w, 0, () => {
      w.choose("roundness", "pill");
    });
    await runOut(w);
    expect(w.notice).toContain("images/logo.png: unsafe");
    expect(w.server.files.size).toBe(0);
    at(w, 0, () => {
      w.choose("roundness", "pill");
    });
    await runOut(w);
    expect(w.server.d.brand.roundness).toBe("pill");
    expect(w.label).toBe("Saved");
  });
});
