// @vitest-environment happy-dom
/**
 * "New zone" on Zones and layouts (#1706 point 7; static/studio-zones.js): a name only, the key
 * made from it with the keys the page read taken, and once more with the event's keys when
 * someone added that key meanwhile; then the new zone opens.
 */
import type { HTMLFormElement, Window } from "happy-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiAnswer } from "../static/studio-zones.js";
import { newZone } from "../static/studio-zones.js";

const win = globalThis as unknown as Window;
let posted: unknown[];
let opened: string[];
let shown: string[];

function page(answers: ApiAnswer[]) {
  win.document.body.innerHTML = `<form data-new-zone data-taken="entrance main_hall">
    <input name="name" value="  Main hall "><button type="submit">Add zone</button></form>`;
  const api = vi.fn((method: string, _url: string, body?: unknown) => {
    if (method === "GET") return Promise.resolve({ ok: true, status: 200, data: { zones: [{ key: "main_hall" }, { key: "main_hall_2" }] } }); // prettier-ignore
    posted.push(body);
    return Promise.resolve(answers.shift() as ApiAnswer);
  });
  const form = win.document.querySelector("form") as HTMLFormElement;
  newZone(form, { api, failure: () => "refused", show: (m) => shown.push(m) }, (url) => opened.push(url)); // prettier-ignore
  form.requestSubmit();
}
const created = (key: string): ApiAnswer => ({ ok: true, status: 201, data: { key } });

beforeEach(() => {
  posted = [];
  opened = [];
  shown = [];
});

describe("a new zone by its name", () => {
  it("makes the key from the name, past the keys taken, and opens the zone", async () => {
    page([created("main_hall_2")]);
    await vi.waitFor(() => {
      expect(opened).toEqual(["/admin/screen/zones/main_hall_2"]);
    });
    expect(posted).toEqual([{ key: "main_hall_2", name: "Main hall", regions: { hero: { idle: "next" } } }]); // prettier-ignore
  });

  it("asks once more with the event's keys when the key was taken meanwhile", async () => {
    page([{ ok: false, status: 409, data: null }, created("main_hall_3")]);
    await vi.waitFor(() => {
      expect(opened).toEqual(["/admin/screen/zones/main_hall_3"]);
    });
    expect(posted.map((b) => (b as { key: string }).key)).toEqual(["main_hall_2", "main_hall_3"]);
  });

  it("says why, and stays, when the zone is refused", async () => {
    page([{ ok: false, status: 400, data: null }]);
    await vi.waitFor(() => {
      expect(shown).toEqual(["refused"]);
    });
    expect(opened).toEqual([]);
  });
});
