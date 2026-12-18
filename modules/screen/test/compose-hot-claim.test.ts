/**
 * Moments' hot game drawn as Screen draws its own (#1265): Screen's fields for the same game over
 * the claim's, and one hot game on the screen, never two.
 */
import { describe, expect, it } from "vitest";
import { overrideOf } from "../src/compose/claims.js";
import type { Override } from "../src/compose/claims.js";
import type { LiveSurge } from "../src/compose/hot-game.js";
import type { ZoneFacts } from "../src/compose/widgets.js";
import { hotClaim } from "../src/compose/zone-claims.js";

const SINCE = "2026-12-11T20:31:00Z";
const facts = (surges: LiveSurge[]): ZoneFacts =>
  ({ now: new Date("2026-12-11T20:41:00Z"), timeZone: "UTC", origin: "https://demo.example", surges }) as unknown as ZoneFacts; // prettier-ignore
const surge = (id: string): LiveSurge => ({
  game: { id, name: "Starfall Rally", status: "active", cover_url: null },
  started_at: SINCE,
  players: 9,
  from: { players: 3, at: SINCE },
  minutes: [{ at: "2026-12-11T20:41:00Z", players: 9 }],
});

function claim(id: string, template = "hot_game"): Override {
  const o = overrideOf({
    id: `hot:${id}`,
    kind: "block",
    zones: [],
    rank: 50,
    source: { module: "moments", event_id: null, ref: id },
    template,
    content: { game: { id, name: "Starfall Rally", cover_url: null }, players: 7, since: SINCE },
    regions: ["hero", "rail"],
    starts_at: SINCE,
    ends_at: null,
  });
  if (o === null) throw new Error("fixture does not parse");
  return o;
}

describe("Moments' hot game", () => {
  it("takes Screen's fields for the same game and covers the hot_game widget", () => {
    const o = hotClaim(claim("g_1"), facts([surge("g_1")]));
    expect(o.covers).toEqual(["hot_game"]);
    const content = o.content;
    expect(content.players).toBe(9);
    expect(content.rise).toEqual({ from: 3, by: 6, at: SINCE, at_text: "20:31" });
    expect((content.follow as { url: string }).url).toBe("https://demo.example/games/g_1");
    expect(content.hold_until).toBe("2026-12-11T20:32:00.000Z");
    expect(content).not.toHaveProperty("empty");
  });

  it("keeps its own content for another game, and leaves other templates alone", () => {
    const other = hotClaim(claim("g_2"), facts([surge("g_1")]));
    expect(other.content).toEqual(claim("g_2").content);
    expect(other.covers).toEqual(["hot_game"]);
    const card = claim("g_1", "announcement");
    expect(hotClaim(card, facts([surge("g_1")]))).toBe(card);
  });
});
