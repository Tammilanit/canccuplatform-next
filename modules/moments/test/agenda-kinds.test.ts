/** Moments' read of the event's kinds (contracts/agenda.md, Kinds for modules; #1705) over a fake agenda. */
import { describe, expect, it } from "vitest";
import { ServiceIdentity } from "@lanstage/kit";
import { httpKinds } from "../src/agenda.js";

const service = new ServiceIdentity({ module: "moments", key: "k".repeat(32) });

function agenda(answer: () => Response): { asked: string[]; fetch: typeof fetch } {
  const asked: string[] = [];
  const fake = (url: string | URL | Request) => {
    const u = new URL(url instanceof Request ? url.url : url);
    asked.push(`${u.pathname}${u.search}`);
    return Promise.resolve(answer());
  };
  return { asked, fetch: fake };
}

describe("the event's kinds", () => {
  it("lists each kind's key and name in the agenda's order", async () => {
    const ok = agenda(() =>
      Response.json({
        kinds_version: 2,
        kinds: [
          { key: "doors", name: "Doors", builtin: true, revision: 1 },
          { key: "cosplay", name: "Cosplay show", builtin: false, revision: 3 },
          { key: 7 },
        ],
      }),
    );
    expect(await httpKinds("http://agenda/", service, ok.fetch)("demo")).toEqual([
      { key: "doors", name: "Doors" },
      { key: "cosplay", name: "Cosplay show" },
    ]);
    expect(ok.asked).toEqual(["/internal/agenda/kinds?tenant_id=demo"]);
  });

  it("is null when the agenda does not answer, so the page keeps what is stored", async () => {
    const down = agenda(() => new Response("", { status: 503 }));
    expect(await httpKinds("http://agenda", service, down.fetch)("demo")).toBeNull();
    const odd = agenda(() => Response.json({ kinds: "x" }));
    expect(await httpKinds("http://agenda", service, odd.fetch)("demo")).toBeNull();
  });
});
