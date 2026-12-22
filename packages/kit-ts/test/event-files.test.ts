/** Files that may live in the event's bucket (contracts/tenants.md, Event storage; plan #949 Task 6). */
import { createServer, type Server } from "node:http";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eventFiles, KitError, ServiceIdentity, withTenant } from "../src/index.js";

const service = new ServiceIdentity({ module: "screen", key: "k".repeat(32) });
const TENANTS = "http://tenants:8080";

interface Call {
  what: string;
  body: Record<string, unknown>;
}

type Answer = (what: string, body: Record<string, unknown>) => Response | Promise<Response>;

function fakeTenants(answer: Answer): { calls: Call[]; fetch: typeof fetch } {
  const calls: Call[] = [];
  const fetchFn: typeof fetch = async (url, init) => {
    const u = new URL(url instanceof Request ? url.url : url);
    expect(u.searchParams.get("tenant_id")).toBe("alpha");
    const what = u.pathname.replace("/internal/tenants/storage/", "");
    const body = JSON.parse(init?.body as string) as Record<string, unknown>;
    calls.push({ what, body });
    return answer(what, body);
  };
  return { calls, fetch: fetchFn };
}

async function text(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
}

let root: string;
let server: Server | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "event-files-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  const running = server;
  server = undefined;
  if (running) await new Promise((done) => running.close(done));
});

async function local(path: string, data = "hello"): Promise<string> {
  const file = join(root, "alpha", "screen", path);
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, data);
  return file;
}

/** A bucket on 127.0.0.1 that only the pinned address reaches: its name does not resolve. */
async function bucket(handler: Parameters<typeof createServer>[1]): Promise<number> {
  const started = createServer(handler);
  server = started;
  await new Promise<void>((done) => started.listen(0, "127.0.0.1", done));
  return (started.address() as AddressInfo).port;
}

const readUrl = (port: number, path = "/events/screen/a.png"): Response =>
  Response.json({
    url: `http://bucket.invalid:${port}${path}?X-Amz-Signature=abc`,
    address: "127.0.0.1",
    expires_at: "2026-12-08T12:05:00Z",
  });

const files = (answer: Answer) => {
  const t = fakeTenants(answer);
  return { t, files: eventFiles(TENANTS, service, { fetchFn: t.fetch, root }) };
};

describe("eventFiles", () => {
  it("offers module, path and bytes as the calling module", async () => {
    const { t, files: f } = files(() => Response.json({ moves: true }));
    await withTenant("alpha", () => f.offer("assets/a.png", 5));
    expect(t.calls).toEqual([
      { what: "offer", body: { module: "screen", path: "assets/a.png", bytes: 5 } },
    ]);
  });

  it("a failed offer is not an upload failure: the file stays local", async () => {
    const { files: f } = files(() => {
      throw new TypeError("fetch failed");
    });
    await withTenant("alpha", () => f.offer("a.png", 5));
    const down = files(() => new Response("", { status: 500 }));
    await withTenant("alpha", () => down.files.offer("a.png", 5));
  });

  it("opens the local file first, without asking tenants", async () => {
    await local("a.png", "local bytes");
    const { t, files: f } = files(() => Response.json({}));
    const opened = await withTenant("alpha", () => f.open("a.png"));
    expect(opened?.size).toBe(11);
    expect(await text(opened?.stream as Readable)).toBe("local bytes");
    expect(t.calls).toEqual([]);
  });

  it("falls back to the bucket when the local file vanished", async () => {
    const port = await bucket((req, res) => {
      expect(req.headers.host).toBe(`bucket.invalid:${port}`);
      res.writeHead(200, { "content-length": "6" }).end("remote");
    });
    const { t, files: f } = files(() => readUrl(port));
    const opened = await withTenant("alpha", () => f.open("a.png"));
    expect(await text(opened?.stream as Readable)).toBe("remote");
    expect(opened?.size).toBe(6);
    expect(t.calls).toEqual([{ what: "read-url", body: { module: "screen", path: "a.png" } }]);
  });

  it("answers null for a file that is neither local nor stored", async () => {
    const { files: f } = files(() =>
      Response.json({ error: { code: "not_stored", message: "no" } }, { status: 404 }),
    );
    expect(await withTenant("alpha", () => f.open("a.png"))).toBeNull();
  });

  it("is 503 storage_unavailable when the bucket or tenants cannot be reached", async () => {
    const down = files(() =>
      Response.json({ error: { code: "storage_unavailable" } }, { status: 503 }),
    );
    const err = await withTenant("alpha", () => down.files.open("a.png")).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KitError);
    expect((err as KitError).status).toBe(503);
    expect((err as KitError).code).toBe("storage_unavailable");
    const closed = files(() => readUrl(1));
    const refused = await withTenant("alpha", () => closed.files.open("a.png")).catch(
      (e: unknown) => e,
    );
    expect((refused as KitError).code).toBe("storage_unavailable");
  });

  it("connects only to the pinned address and never follows a redirect", async () => {
    let hits = 0;
    const port = await bucket((req, res) => {
      hits += 1;
      res.writeHead(302, { location: `http://127.0.0.1:${port}/elsewhere` }).end();
    });
    const { files: f } = files(() => readUrl(port));
    const err = await withTenant("alpha", () => f.open("a.png")).catch((e: unknown) => e);
    expect((err as KitError).code).toBe("storage_unavailable");
    expect(hits).toBe(1);
  });

  it("removes a local file and answers its bytes to release", async () => {
    const file = await local("a.png", "12345");
    const { t, files: f } = files(() => Response.json({ local: true }));
    expect(await withTenant("alpha", () => f.remove("a.png"))).toEqual({ localBytes: 5 });
    await expect(stat(file)).rejects.toThrow();
    expect(t.calls[0]).toEqual({ what: "forget", body: { module: "screen", path: "a.png" } });
  });

  it("removes a stored file in tenants only: nothing to release, no local file kept", async () => {
    const { files: f } = files(() => Response.json({ local: false }));
    expect(await withTenant("alpha", () => f.remove("a.png"))).toEqual({ localBytes: 0 });
  });

  it("a remove tenants cannot answer fails whole", async () => {
    const file = await local("a.png");
    const { files: f } = files(() => {
      throw new TypeError("fetch failed");
    });
    const err = await withTenant("alpha", () => f.remove("a.png")).catch((e: unknown) => e);
    expect((err as KitError).code).toBe("tenants_unavailable");
    expect(await readFile(file, "utf8")).toBe("hello");
  });

  it("refuses a path that leaves the module's tree", async () => {
    const { t, files: f } = files(() => Response.json({}));
    await expect(withTenant("alpha", () => f.offer("../x", 1))).rejects.toThrow();
    await expect(withTenant("alpha", () => f.open("../x"))).rejects.toThrow();
    await expect(withTenant("alpha", () => f.remove("../x"))).rejects.toThrow();
    expect(t.calls).toEqual([]);
  });

  it("copies a moved file to the module's tmp folder for a job", async () => {
    const port = await bucket((_req, res) => res.writeHead(200).end("deck"));
    const { files: f } = files(() => readUrl(port));
    const copy = await withTenant("alpha", () => f.localCopy("decks/a.pdf"));
    expect(copy.startsWith(join(root, "alpha", "screen", "tmp", "remote-"))).toBe(true);
    expect(await readFile(copy, "utf8")).toBe("deck");
    await unlink(copy);
    const here = await local("decks/b.pdf");
    expect(await withTenant("alpha", () => f.localCopy("decks/b.pdf"))).toBe(here);
  });

  it("leaves no partial copy when the bucket's answer breaks off", async () => {
    const port = await bucket((_req, res) => {
      res.writeHead(200, { "content-length": "100" });
      res.write("dec", () => res.destroy());
    });
    const { files: f } = files(() => readUrl(port));
    await expect(withTenant("alpha", () => f.localCopy("decks/a.pdf"))).rejects.toMatchObject({
      code: "storage_unavailable",
    });
    expect(await readdir(join(root, "alpha", "screen", "tmp"))).toEqual([]);
  });

  it("passes a failed local write on as it is, not as an outage", async () => {
    const port = await bucket((_req, res) => res.writeHead(200).end("deck"));
    const { files: f } = files(() => readUrl(port));
    const tmp = join(root, "alpha", "screen", "tmp");
    await mkdir(tmp, { recursive: true });
    await chmod(tmp, 0o500);
    try {
      await expect(withTenant("alpha", () => f.localCopy("decks/a.pdf"))).rejects.toMatchObject({
        code: "EACCES",
      });
    } finally {
      await chmod(tmp, 0o700);
    }
  });

  it("offers every file again except tmp/", async () => {
    await local("assets/a.png", "1");
    await local("photos/x/b.jpg", "22");
    await local("tmp/upload-1", "333");
    const { t, files: f } = files(() => Response.json({ moves: true }));
    expect(await withTenant("alpha", () => f.reofferAll())).toBe(2);
    expect(
      t.calls.map((c) => c.body).sort((a, b) => String(a.path).localeCompare(String(b.path))),
    ).toEqual([
      { module: "screen", path: "assets/a.png", bytes: 1 },
      { module: "screen", path: "photos/x/b.jpg", bytes: 2 },
    ]);
    expect(await withTenant("alpha", () => f.reofferAll("photos"))).toBe(1);
    expect(t.calls.at(-1)?.body).toEqual({ module: "screen", path: "photos/x/b.jpg", bytes: 2 });
  });
});
