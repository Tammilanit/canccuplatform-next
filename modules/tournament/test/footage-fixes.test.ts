// Review fixes for the footage (#951): the link copy's DNS lookup, the sniffed brands, and a
// pushed or pinned item that sits outside the pool in rotation.
import { lookup } from "node:dns";
import { describe, expect, test } from "vitest";
import { SLOT_MS, footageNow } from "../src/footage-feed.js";
import type { Showable } from "../src/footage-feed.js";
import { sniff } from "../src/footage-files.js";
import { lookupWith } from "../src/footage-links.js";

const item = (id: string, o: Partial<Showable> = {}): Showable => ({
  id,
  kind: "photo",
  url: `/f/${id}`,
  sound: false,
  pinned: false,
  push_at: null,
  sender: id,
  name: id,
  tagged: [],
  created_at: 0,
  ...o,
});

describe("the link copy's lookup", () => {
  const ask = (isPrivate: boolean, options: object) =>
    new Promise<{ err: Error | null; address: unknown; family: number | undefined }>((resolve) => {
      (lookupWith(() => isPrivate) as unknown as typeof lookup)("localhost", options, ((
        err: Error | null,
        address: unknown,
        family?: number,
      ) => {
        resolve({ err, address, family });
      }) as never);
    });

  test("answers with an array when Node asks for all addresses", async () => {
    const r = await ask(false, { all: true, hints: 32 });
    expect(r.err).toBeNull();
    expect(Array.isArray(r.address)).toBe(true);
  });

  test("answers with one address and its family otherwise", async () => {
    const r = await ask(false, {});
    expect(r.err).toBeNull();
    expect(typeof r.address).toBe("string");
    expect([4, 6]).toContain(r.family);
  });

  test("fails on a private answer either way", async () => {
    expect((await ask(true, { all: true })).err?.message).toBe("private address");
    expect((await ask(true, {})).err?.message).toBe("private address");
  });

  test("a real connection works with the lookup", async () => {
    const https = await import("node:https");
    const { createServer } = https;
    const server = createServer(
      (await import("./footage-tls.js")).tls,
      (_req, res) => void res.end("ok"),
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as { port: number }).port;
    const code = await new Promise<string>((resolve) => {
      https
        .get(`https://localhost:${String(port)}/`, {
          lookup: lookupWith(() => false),
          rejectUnauthorized: false,
        })
        .on("response", (res) => {
          res.resume();
          resolve(String(res.statusCode));
        })
        .on("error", (e) => {
          resolve(e.message);
        });
    });
    server.close();
    expect(code).toBe("200");
  });
});

describe("the sniffed clip brands", () => {
  const head = (brand: string) => Buffer.from(`\0\0\0\x20ftyp${brand}\0\0\0\0`, "latin1");
  test.each(["isom", "mp42", "avc1", "M4V ", "3gp4"])("%s is an MP4 clip", (b) => {
    expect(sniff(head(b))?.type).toBe("video/mp4");
  });
  test("qt stays a MOV", () => {
    expect(sniff(head("qt  "))?.type).toBe("video/quicktime");
  });
  test.each(["heic", "mif1", "avif", "M4A "])("%s is refused", (b) => {
    expect(sniff(head(b))).toBeNull();
  });
});

describe("a pushed or pinned item outside the pool", () => {
  const pool = [item("a"), item("b")];
  const other = item("c", { session_id: "other" } as Partial<Showable>);
  test("a pinned item of another session holds the screens", () => {
    const pinned = { ...other, pinned: true };
    expect(footageNow(pool, 0, 3, [...pool, pinned])?.item.id).toBe("c");
  });
  test("a pushed item of another session takes the slot", () => {
    const pushed = { ...other, push_at: SLOT_MS * 5 + 1 };
    expect(footageNow(pool, SLOT_MS * 5 + 2, 3, [...pool, pushed])?.item.id).toBe("c");
  });
});
