// @vitest-environment happy-dom
// Playing now's banner (#1088; frames r3-10a, r2-10b, 10a): the game's art, who plays it, and the
// grow step's facts, each drawn only where the view carries it.
import { describe, expect, it } from "vitest";
import { withPlayers } from "../src/playing-people.js";
import { DEFAULT_TEMPLATES } from "../src/templates.js";
import { renderTree } from "../src/tree.js";

const draw = (view: Record<string, unknown>): HTMLElement => {
  const box = document.createElement("div");
  box.append(...renderTree(DEFAULT_TEMPLATES.now_playing ?? [], { qr: null, stale: false, empty: false, ...view })); // prettier-ignore
  return box;
};

const ART = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";

describe("who plays a game", () => {
  it("derives up to four letters, the first two nicks and +N for the rest", () => {
    const view = withPlayers({ games: [{ name: "Quest", players: 5, names: ["Juno", "pike", "Olli", "Lumi", "Rax"] }] }); // prettier-ignore
    const game = (view.games as Record<string, unknown>[])[0];
    expect(game).toMatchObject({ nicks: "Juno, pike", more: 3 });
    expect(game?.avatars).toEqual([{ letter: "J" }, { letter: "P" }, { letter: "O" }, { letter: "L" }]); // prettier-ignore
  });

  it("counts in +N every player not named on the banner, also with fewer names than players", () => {
    const view = withPlayers({ games: [{ name: "Quest", players: 4, names: ["Juno"] }, { name: "Kart", players: 5, names: ["Wren", "Quill"] }] }); // prettier-ignore
    const [quest, kart] = view.games as Record<string, unknown>[];
    expect(quest).toMatchObject({ nicks: "Juno", more: 3 });
    expect(kart).toMatchObject({ nicks: "Wren, Quill", more: 3 });
  });

  it("draws no one for a game without names, and no +N when all are named", () => {
    const view = withPlayers({ games: [{ name: "Kart", players: 2 }, { name: "Farm", players: 2, names: ["Wren", "Quill"] }] }); // prettier-ignore
    const [kart, farm] = view.games as Record<string, unknown>[];
    expect(kart).not.toHaveProperty("nicks");
    expect(farm).toMatchObject({ nicks: "Wren, Quill" });
    expect(farm).not.toHaveProperty("more");
  });

  it("gives the line's folded form, the first nick and +N, where two nicks are drawn", () => {
    const view = withPlayers({ games: [{ name: "Racer", players: 4, names: ["Kestrel", "Vega"] }, { name: "Quest", players: 4, names: ["Juno"] }, { name: "Farm", players: 2, names: ["Wren", "Quill"] }] }); // prettier-ignore
    const [racer, quest, farm] = view.games as Record<string, unknown>[];
    expect(racer?.folded).toEqual({ nick: "Kestrel", more: 3 });
    expect(quest).not.toHaveProperty("folded");
    expect(farm?.folded).toEqual({ nick: "Wren", more: 1 });
  });

  // The review of #1088: a count below the names drew "Kestrel +0", or "+-1" with no players.
  it("counts the folded form's +N from the names when the players count is lower", () => {
    const view = withPlayers({ games: [{ name: "Racer", players: 1, names: ["Kestrel", "Vega"] }, { name: "Kart", players: 0, names: ["Wren", "Quill", "Pike"] }] }); // prettier-ignore
    const [racer, kart] = view.games as Record<string, unknown>[];
    expect(racer?.folded).toEqual({ nick: "Kestrel", more: 1 });
    expect(kart?.folded).toEqual({ nick: "Wren", more: 2 });
  });
});

describe("the banner's template", () => {
  it("draws the art, the avatars, the nicks, +N, the count's trend and the facts", () => {
    const games = (withPlayers({ games: [{ name: "Quest", players: 5, trend: "up", art_url: ART, names: ["Juno", "Pike", "Olli", "Lumi", "Rax"], facts: [{ text: "since 21:40 · peak 6 at 22:15" }, { text: "9 h tonight" }] }] }).games); // prettier-ignore
    const row = draw({ available: true, games }).querySelector(".lanstage-widget__row");
    expect(row?.querySelector("img.lanstage-widget__cover")?.getAttribute("src")).toBe(ART);
    expect([...(row?.querySelectorAll(".lanstage-widget__avatar") ?? [])].map((a) => a.textContent)).toEqual(["J", "P", "O", "L"]); // prettier-ignore
    expect(row?.querySelector(".lanstage-widget__nicks")?.textContent).toBe("Juno, Pike");
    expect(row?.querySelector(".lanstage-widget__more")?.textContent).toBe("+3");
    expect(row?.querySelector(".lanstage-widget__trend--up")).not.toBeNull();
    expect([...(row?.querySelectorAll(".lanstage-widget__fact") ?? [])].map((f) => f.textContent)).toEqual(["since 21:40 · peak 6 at 22:15", "9 h tonight"]); // prettier-ignore
  });

  it("draws a plain name and count for a game with none of them", () => {
    const row = draw({ available: true, games: [{ name: "Kart", players: 2 }] }).querySelector(".lanstage-widget__row"); // prettier-ignore
    for (const part of ["cover", "who", "fact"]) expect(row?.querySelector(`.lanstage-widget__${part}`), part).toBeNull(); // prettier-ignore
    // "playing" is the grown banner's unit under the count; games-banner.css shows it only there.
    expect(row?.textContent).toBe("Kart2playing");
  });
});
