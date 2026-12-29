/** Moments' calls of Screen's images, zone names and food hold (contracts/screen.md, For Moments) over a fake Screen. */
import { describe, expect, it } from "vitest";
import { ServiceIdentity } from "@lanstage/kit";
import { screenClient } from "../src/cues/screen.js";

const service = new ServiceIdentity({ module: "moments", key: "k".repeat(32) });

function screen(answer: (path: string) => Response): { asked: string[]; fetch: typeof fetch } {
  const asked: string[] = [];
  const fake = (url: string | URL | Request) => {
    const u = new URL(url instanceof Request ? url.url : url);
    asked.push(`${u.pathname}${u.search}`);
    return Promise.resolve(answer(u.pathname));
  };
  return { asked, fetch: fake };
}

describe("Screen's images for the photo picker", () => {
  it("lists the event's images, and none when Screen does not answer", async () => {
    const images = [{ id: "as_1", title: "Poster", url: "/api/screen/files/a.png" }];
    const ok = screen(() => Response.json({ images }));
    expect(await screenClient("http://screen/", service, ok.fetch).images("demo")).toEqual(images);
    expect(ok.asked).toEqual(["/internal/screen/images?tenant_id=demo"]);
    const down = screen(() => new Response("", { status: 503 }));
    expect(await screenClient("http://screen", service, down.fetch).images("demo")).toEqual([]);
  });

  it("reads an image's bytes with its type, and null for one the event lacks", async () => {
    const s = screen((path) =>
      path.endsWith("/as_1")
        ? new Response("bytes", { headers: { "content-type": "image/png" } })
        : new Response("{}", { status: 404 }),
    );
    const client = screenClient("http://screen", service, s.fetch);
    const got = await client.image("demo", "as_1");
    expect(got?.type).toBe("image/png");
    expect(got?.body.toString()).toBe("bytes");
    expect(await client.image("demo", "as_2")).toBeNull();
    expect(s.asked[0]).toBe("/internal/screen/images/as_1?tenant_id=demo");
  });
});

describe("Screen's zone names (#638)", () => {
  it("lists each zone's key and name, and none when Screen does not answer", async () => {
    const zones = [{ key: "main", name: "Main hall" }];
    const ok = screen(() => Response.json({ zones }));
    expect(await screenClient("http://screen", service, ok.fetch).zones("demo")).toEqual(zones);
    expect(ok.asked).toEqual(["/internal/screen/zones?tenant_id=demo"]);
    const down = screen(() => new Response("", { status: 503 }));
    expect(await screenClient("http://screen", service, down.fetch).zones("demo")).toEqual([]);
  });
});

describe("Pizza is here's full screen (#1184)", () => {
  it("reads Screen's food_full_minutes, 0 included", async () => {
    const ok = screen(() => Response.json({ food_full_minutes: 0 }));
    expect(await screenClient("http://screen", service, ok.fetch).foodFullMinutes("demo")).toBe(0);
    expect(ok.asked).toEqual(["/internal/screen/food-hold?tenant_id=demo"]);
  });

  it("fails when Screen does not answer or answers no number, so the rule keeps its default", async () => {
    const down = screen(() => new Response("", { status: 503 }));
    await expect(screenClient("http://screen", service, down.fetch).foodFullMinutes("demo")).rejects.toThrow(); // prettier-ignore
    const odd = screen(() => Response.json({ food_full_minutes: "5" }));
    await expect(screenClient("http://screen", service, odd.fetch).foodFullMinutes("demo")).rejects.toThrow(); // prettier-ignore
  });
});

describe("Screen's layouts for the Scenes editor (#1705)", () => {
  it("lists each layout with its name and boxes, and null when Screen does not answer", async () => {
    const layouts = [
      {
        id: "pulse",
        name: "One big",
        aspect: "16:9",
        grid: { columns: 12, rows: 12 },
        areas: [{ column: 1, row: 1, columns: 12, rows: 1 }],
      },
    ];
    const ok = screen(() => Response.json({ layouts: [...layouts, { id: 3 }] }));
    expect(await screenClient("http://screen", service, ok.fetch).layouts("demo")).toEqual(layouts);
    expect(ok.asked).toEqual(["/internal/screen/layouts?tenant_id=demo"]);
    const down = screen(() => new Response("", { status: 503 }));
    expect(await screenClient("http://screen", service, down.fetch).layouts("demo")).toBeNull();
  });
});
