// Reading an art link for the copy (#1039): the crew pastes the link and the module fetches it,
// so only https on a named host is asked, redirects are checked hop by hop, and a body larger than
// one picture is no art.
import { describe, expect, test } from "vitest";
import { readArtLink } from "../src/game-art.js";

type Answer = { status: number; body?: Uint8Array; location?: string };

/** A fetch that answers by URL and keeps what it was asked. */
function fakeFetch(answers: Record<string, Answer>) {
  const asked: string[] = [];
  const fn = (input: URL, init?: RequestInit) => {
    const url = input.href;
    asked.push(url);
    expect(init?.redirect).toBe("manual");
    const a = answers[url] ?? { status: 404 };
    const headers = new Headers(a.location === undefined ? {} : { location: a.location });
    return Promise.resolve(new Response(a.body ?? null, { status: a.status, headers }));
  };
  return { asked, fn: fn as unknown as typeof fetch };
}

const IMAGE = new Uint8Array([1, 2, 3, 4]);

describe("reading an art link", () => {
  test("an https link on a named host gives its bytes", async () => {
    const f = fakeFetch({ "https://cdn.example/a.jpg": { status: 200, body: IMAGE } });
    expect(await readArtLink("https://cdn.example/a.jpg", f.fn)).toEqual(Buffer.from(IMAGE));
  });

  test.each([
    "http://cdn.example/a.jpg",
    "https://127.0.0.1/a.jpg",
    "https://[::1]/a.jpg",
    "https://169.254.169.254/latest",
    "https://tenants/a.jpg",
    "https://localhost/a.jpg",
    "https://cdn.example:8443/a.jpg",
    "not a link",
  ])("%s is never asked", async (link) => {
    const f = fakeFetch({});
    expect(await readArtLink(link, f.fn)).toBeNull();
    expect(f.asked).toEqual([]);
  });

  test("a redirect is followed only to another allowed link", async () => {
    const ok = fakeFetch({
      "https://store.example/a": { status: 302, location: "https://cdn.example/a.jpg" },
      "https://cdn.example/a.jpg": { status: 200, body: IMAGE },
    });
    expect(await readArtLink("https://store.example/a", ok.fn)).toEqual(Buffer.from(IMAGE));
    const bad = fakeFetch({
      "https://store.example/a": { status: 301, location: "http://10.0.0.5/a.jpg" },
    });
    expect(await readArtLink("https://store.example/a", bad.fn)).toBeNull();
    expect(bad.asked).toEqual(["https://store.example/a"]);
  });

  test("a loop of redirects ends", async () => {
    const f = fakeFetch({
      "https://a.example/x": { status: 302, location: "https://a.example/x" },
    });
    expect(await readArtLink("https://a.example/x", f.fn)).toBeNull();
    expect(f.asked.length).toBeLessThanOrEqual(4);
  });

  test("anything but a 200, or more than 8 MB, is no art", async () => {
    const big = new Uint8Array(8 * 1024 * 1024 + 1);
    const f = fakeFetch({
      "https://cdn.example/gone.jpg": { status: 404 },
      "https://cdn.example/big.jpg": { status: 200, body: big },
    });
    expect(await readArtLink("https://cdn.example/gone.jpg", f.fn)).toBeNull();
    expect(await readArtLink("https://cdn.example/big.jpg", f.fn)).toBeNull();
  });

  test("a fetch that fails is no art", async () => {
    const fn = (() => Promise.reject(new Error("offline"))) as typeof fetch;
    expect(await readArtLink("https://cdn.example/a.jpg", fn)).toBeNull();
  });
});
