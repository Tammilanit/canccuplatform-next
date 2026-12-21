/**
 * The game picker's catalogue (contracts/tournament.md, Sessions; contracts/games.md, For
 * Tournament; #1418): Tournament reads it as a module, with the kit's service identity and the
 * event's id, so a draft, `sign_in` or `venue_only` event lists it as a `public` one does.
 */
import { describe, expect, it } from "vitest";
import { SERVICE_HEADER, ServiceIdentity } from "@lanstage/kit";
import { httpGames } from "../src/games.js";
import { SERVICE_KEY } from "./helpers.js";

const ORDERED = [
  { id: "g_2", name: "Space Pilots", cover_url: "/files/demo/games/pilots.png" },
  { id: "g_3", name: "Block Builders", cover_url: null },
  { id: "g_1", name: "Arena", cover_url: null },
];
const MODES: Record<string, string> = { demo: "public", draft: "draft", closed: "sign_in", venue: "venue_only" }; // prettier-ignore

/** Games as its contract says: a guest's read follows the mode, a module's answers in each. */
function fakeGames(asked: URL[]): typeof fetch {
  const games = new ServiceIdentity({ module: "games", key: SERVICE_KEY });
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    asked.push(url);
    const headers = new Headers(init?.headers);
    if (url.pathname === "/api/games/catalogue") {
      const open = MODES[headers.get("host")?.split(".")[0] ?? ""] === "public";
      return Promise.resolve(open ? Response.json({ games: ORDERED }) : new Response("{}", { status: 403 })); // prettier-ignore
    }
    if (url.pathname !== "/internal/games/catalogue/active")
      return Promise.resolve(new Response("{}", { status: 404 }));
    const caller = games.verify(headers.get(SERVICE_HEADER));
    if (caller !== "tournament") return Promise.resolve(new Response("{}", { status: 403 }));
    const known = MODES[url.searchParams.get("tenant_id") ?? ""] !== undefined;
    return Promise.resolve(
      known
        ? Response.json({ catalogue_version: 3, featured: ["g_2"], games: [...ORDERED, { id: 7 }] })
        : new Response("{}", { status: 404 }),
    );
  };
}

const service = new ServiceIdentity({ module: "tournament", key: SERVICE_KEY });

describe("the game picker's catalogue", () => {
  it.each(Object.entries(MODES))(
    "lists the catalogue in its order in the %s event (%s)",
    async (tenant) => {
      const asked: URL[] = [];
      const games = httpGames("http://games:8080/", service, fakeGames(asked));
      expect(await games.catalogue(tenant)).toEqual(ORDERED);
      expect(asked.map((u) => u.href)).toEqual([
        `http://games:8080/internal/games/catalogue/active?tenant_id=${tenant}`,
      ]);
    },
  );

  it("is null while games does not answer, and with no games module", async () => {
    const asked: URL[] = [];
    expect(await httpGames("http://games:8080", service, fakeGames(asked)).catalogue("nowhere")).toBeNull(); // prettier-ignore
    const down: typeof fetch = () => Promise.reject(new Error("connection refused"));
    expect(await httpGames("http://games:8080", service, down).catalogue("demo")).toBeNull();
    expect(await httpGames("", service, fakeGames(asked)).catalogue("demo")).toBeNull();
    expect(asked).toHaveLength(1);
  });
});
