/**
 * The event's layouts for Moments (contracts/screen.md, For Moments; #1705): the Scenes editor
 * picks a zone's layout by name and a small picture, as Studio offers them, so Screen lists the
 * built-ins (a theme's own of the same id in their place) and the theme's own, Living first.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ServiceIdentity } from "@lanstage/kit";
import { DATABASE_URL, SERVICE_KEY, harness } from "./helpers.js";
import type { Harness } from "./helpers.js";
import type { ThemeNow } from "../src/compose/sources.js";

interface Listed {
  id: string;
  name: string;
  aspect: string;
  grid: { columns: number; rows: number };
  areas: { column: number; row: number; columns: number; rows: number }[];
}

describe.skipIf(!DATABASE_URL)("the event's layouts for Moments", () => {
  let h: Harness;
  const moments = new ServiceIdentity({ module: "moments", key: SERVICE_KEY });
  const internal = (url: string, signed = true) =>
    h.app.inject({
      method: "GET",
      url,
      headers: { host: "screen:8080", ...(signed ? moments.headers("screen") : {}) },
    });
  const own = (id: string, name: string) => ({
    id,
    name,
    aspect: "16:9",
    grid: { columns: 2, rows: 1 },
    regions: [
      { id: "a", area: { column: 1, row: 1, columns: 1, rows: 1 }, widgets: [] },
      { id: "b", area: { column: 2, row: 1, columns: 1, rows: 1 }, widgets: [] },
    ],
  });

  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => {
    await h.close();
  });

  it("lists Living, the built-ins with Studio's names, then the theme's own, each with its boxes", async () => {
    h.sources.theme = {
      ...(h.sources.theme ?? {}),
      revision: 3,
      layouts: [own("split", "Our split"), own("arcade_wall", "Arcade wall")],
    } as unknown as ThemeNow;
    const r = await internal("/internal/screen/layouts?tenant_id=alpha");
    expect(r.statusCode).toBe(200);
    const { layouts } = r.json<{ layouts: Listed[] }>();
    const ids = layouts.map((l) => l.id);
    expect(ids.slice(0, 3)).toEqual(["living", "pulse", "dashboard"]);
    // Living as Studio's zone editor offers it: its name, drawn on One big's boxes.
    expect(layouts[0]?.name).toBe("Living");
    expect(layouts[0]?.areas).toEqual(layouts[1]?.areas);
    expect(layouts[1]?.name).toBe("One big");
    expect(layouts[1]?.areas.length).toBeGreaterThan(2);
    expect(layouts.find((l) => l.id === "split")?.name).toBe("Our split");
    expect(ids.at(-1)).toBe("arcade_wall");
    expect(layouts.at(-1)).toEqual({
      id: "arcade_wall",
      name: "Arcade wall",
      aspect: "16:9",
      grid: { columns: 2, rows: 1 },
      areas: [
        { column: 1, row: 1, columns: 1, rows: 1 },
        { column: 2, row: 1, columns: 1, rows: 1 },
      ],
    });
  });

  it("answers only a module's service identity, and 404 for an event it does not know", async () => {
    expect((await internal("/internal/screen/layouts?tenant_id=alpha", false)).statusCode).toBe(
      401,
    );
    expect((await internal("/internal/screen/layouts?tenant_id=zzz")).statusCode).toBe(404);
  });
});
