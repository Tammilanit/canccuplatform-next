/**
 * Files that may live in the event's own bucket (contracts/tenants.md, Event storage; #949).
 *
 * A module still writes every file to the platform volume first, as before (reserve, write,
 * rename), then offers it; tenants' mover takes it to the bucket and deletes the local copy. So a
 * read tries the local file first and asks tenants for the bucket copy only when it is gone, and a
 * delete asks tenants first whether the file is local. The bucket is read through a URL tenants
 * signs, at the address tenants' guard checked: the connection goes to that address (no second
 * DNS lookup) and never follows a redirect, so a bucket's name cannot be turned towards the
 * platform's own network. The URL opens the object for 300 s: it stays in memory, never in a log
 * or an answer to a client.
 */
import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, open, readdir, rm, stat, unlink } from "node:fs/promises";
import * as http from "node:http";
import * as https from "node:https";
import { isIPv6, type LookupFunction } from "node:net";
import { dirname, join, relative } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { KitError } from "./errors.js";
import type { Logger } from "./log.js";
import type { ServiceIdentity } from "./service.js";
import { requireTenant, tenantFile, tenantFilesDir } from "./tenant.js";

export interface OpenedFile {
  readonly stream: Readable;
  readonly size: number;
}

export interface EventFiles {
  /** After the file is written; a failure is logged, never thrown: the file stays local. */
  offer(path: string, bytes: number): Promise<void>;
  /** The local file, else the bucket copy; null when it is in neither. */
  open(path: string): Promise<OpenedFile | null>;
  /**
   * Deletes the file wherever it is; `localBytes` is what it took on the platform (0 for a file in
   * the bucket). The caller releases what it reserved, as before: tenants counts a moved file's
   * bytes again when it is forgotten, so the release balances either way.
   */
  remove(path: string): Promise<{ localBytes: number }>;
  /** A local path to the file, downloaded to `tmp/remote-…` when it moved: the caller deletes that. */
  localCopy(path: string): Promise<string>;
  /**
   * Offers every file of the module's tree again (not `tmp/`), or only those under `under`
   * (screen's `files`, not its renders): the repair for a lost offer.
   */
  reofferAll(under?: string): Promise<number>;
}

export interface EventFilesOptions {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  root?: string;
  log?: Logger;
}

const TENANTS_TIMEOUT_MS = 10_000;
const BUCKET_TIMEOUT_MS = 30_000;

const unavailable = (code: "tenants_unavailable" | "storage_unavailable", detail: string) =>
  new KitError(`the event's storage is unreachable: ${detail}`, { status: 503, code });

/** The calls a local write stream makes: an error from one of them is the disk's, not the bucket's. */
const WRITE_CALLS = new Set(["open", "write", "writev", "close"]);

const isMissing = (err: unknown): boolean =>
  (err as { code?: unknown }).code === "ENOENT" || (err as { code?: unknown }).code === "ENOTDIR";

/** A lookup that answers only `address`, whatever name it is asked for. */
function pinned(address: string): LookupFunction {
  const family = isIPv6(address) ? 6 : 4;
  return ((_host: string, options: { all?: boolean }, done: (...args: unknown[]) => void) => {
    if (options.all) done(null, [{ address, family }]);
    else done(null, address, family);
  }) as unknown as LookupFunction;
}

function fetchObject(url: string, address: string, timeoutMs: number): Promise<OpenedFile | null> {
  const target = new URL(url);
  const client = target.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const request = client.get(
      target,
      { lookup: pinned(address), timeout: timeoutMs, servername: target.hostname },
      (response) => {
        const status = response.statusCode ?? 0;
        if (status === 200) {
          resolve({ stream: response, size: Number(response.headers["content-length"] ?? -1) });
          return;
        }
        response.resume();
        if (status === 404) resolve(null);
        // A redirect is not followed: it could point anywhere, the platform's network included.
        else reject(unavailable("storage_unavailable", `the bucket answered ${status}`));
      },
    );
    request.on("timeout", () => {
      request.destroy(new Error("timed out"));
    });
    request.on("error", (err) => {
      reject(unavailable("storage_unavailable", err.message));
    });
  });
}

export function eventFiles(
  tenantsUrl: string,
  service: Pick<ServiceIdentity, "module" | "headers">,
  options: EventFilesOptions = {},
): EventFiles {
  const base = `${tenantsUrl.replace(/\/+$/, "")}/internal/tenants/storage`;
  const module = service.module;
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? TENANTS_TIMEOUT_MS;
  const root = options.root;
  const localPath = (path: string): string => tenantFile(module, path, root);

  const call = async (what: string, body: Record<string, unknown>): Promise<Response> => {
    const url = `${base}/${what}?tenant_id=${encodeURIComponent(requireTenant())}`;
    try {
      return await fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...service.headers("tenants") },
        body: JSON.stringify({ module, ...body }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw unavailable("tenants_unavailable", String(err));
    }
  };

  const openLocal = async (path: string): Promise<OpenedFile | null> => {
    try {
      // An open handle keeps reading even when the mover deletes the file meanwhile.
      const handle = await open(localPath(path), "r");
      const { size } = await handle.stat();
      return { stream: handle.createReadStream(), size };
    } catch (err) {
      if (isMissing(err)) return null;
      throw err;
    }
  };

  const openRemote = async (path: string): Promise<OpenedFile | null> => {
    const response = await call("read-url", { path });
    if (response.status === 404) return null;
    if (!response.ok)
      throw unavailable("storage_unavailable", `read-url answered ${response.status}`);
    const { url, address } = (await response.json()) as { url: string; address: string };
    return fetchObject(url, address, BUCKET_TIMEOUT_MS);
  };

  const files: EventFiles = {
    async offer(path, bytes) {
      localPath(path);
      try {
        const response = await call("offer", { path, bytes });
        if (!response.ok) throw new Error(`offer answered ${response.status}`);
      } catch (err) {
        options.log?.warn(
          { err, path },
          "offering a file to the event's bucket failed; it stays local",
        );
      }
    },

    async open(path) {
      localPath(path);
      return (await openLocal(path)) ?? (await openRemote(path));
    },

    async remove(path) {
      const file = localPath(path);
      const response = await call("forget", { path });
      if (!response.ok)
        throw unavailable("tenants_unavailable", `forget answered ${response.status}`);
      const { local } = (await response.json()) as { local: boolean };
      if (!local) return { localBytes: 0 };
      try {
        const { size } = await stat(file);
        await unlink(file);
        return { localBytes: size };
      } catch (err) {
        if (isMissing(err)) return { localBytes: 0 };
        throw err;
      }
    },

    async localCopy(path) {
      const file = localPath(path);
      try {
        await stat(file);
        return file;
      } catch (err) {
        if (!isMissing(err)) throw err;
      }
      const remote = await openRemote(path);
      if (remote === null) throw new KitError("no such file", { status: 404, code: "not_found" });
      const copy = tenantFile(module, `tmp/remote-${randomBytes(8).toString("hex")}`, root);
      await mkdir(dirname(copy), { recursive: true });
      try {
        await pipeline(remote.stream, createWriteStream(copy));
      } catch (err) {
        await rm(copy, { force: true });
        // A failed write here (a full disk) will not clear; a break in the bucket's answer is an
        // outage that does, and the caller tells them apart by the code (screen's render queue).
        if (WRITE_CALLS.has(String((err as { syscall?: unknown }).syscall))) throw err;
        throw unavailable("storage_unavailable", String(err));
      }
      return copy;
    },

    async reofferAll(under) {
      const top = tenantFilesDir(module, root);
      let count = 0;
      const walk = async (dir: string): Promise<void> => {
        let entries;
        try {
          entries = await readdir(dir, { withFileTypes: true });
        } catch (err) {
          if (isMissing(err)) return;
          throw err;
        }
        for (const entry of entries) {
          const full = join(dir, entry.name);
          if (entry.isDirectory()) {
            if (!(dir === top.replace(/\/$/, "") && entry.name === "tmp")) await walk(full);
          } else if (entry.isFile()) {
            await files.offer(relative(top, full), (await stat(full)).size);
            count += 1;
          }
        }
      };
      await walk(under === undefined ? top.replace(/\/$/, "") : tenantFile(module, under, root));
      return count;
    },
  };
  return files;
}
