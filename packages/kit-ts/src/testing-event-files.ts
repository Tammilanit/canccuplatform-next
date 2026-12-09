/**
 * `MemoryEventFiles`: the kit's `EventFiles` for a module's tests (#949), on real local files and
 * an in-memory bucket. A test turns `moves` on and calls `moveAll()` where tenants' mover would
 * run, then checks that the module serves, copies and deletes a file that is no longer local.
 */
import { mkdir, readFile, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { Readable } from "node:stream";
import type { EventFiles, OpenedFile } from "./event-files.js";
import { requireTenant, tenantFile, tenantFilesDir } from "./tenant.js";

const missing = (err: unknown): boolean => (err as { code?: unknown }).code === "ENOENT";

export class MemoryEventFiles implements EventFiles {
  /** Whether the event has a bucket: offers are then kept for `moveAll`. */
  moves = false;
  /** `<tenant>/<path>` → the bytes in the bucket. */
  readonly bucket = new Map<string, Buffer>();
  readonly offers: { tenant: string; path: string; bytes: number }[] = [];
  /** `<tenant>/<path>` of every file removed from the bucket. */
  readonly forgotten: string[] = [];
  private readonly pending = new Set<string>();

  constructor(
    readonly module: string,
    readonly root: string,
  ) {}

  private key(path: string): string {
    tenantFile(this.module, path, this.root);
    return `${requireTenant()}/${path}`;
  }

  private local(key: string): string {
    const [tenant, ...rest] = key.split("/");
    return join(this.root, tenant ?? "", this.module, rest.join("/"));
  }

  offer(path: string, bytes: number): Promise<void> {
    const key = this.key(path);
    this.offers.push({ tenant: requireTenant(), path, bytes });
    if (this.moves) this.pending.add(key);
    return Promise.resolve();
  }

  /** What tenants' mover does: every pending file to the bucket, its local copy deleted. */
  async moveAll(): Promise<number> {
    const keys = [...this.pending];
    for (const key of keys) {
      const file = this.local(key);
      this.bucket.set(key, await readFile(file));
      await unlink(file);
      this.pending.delete(key);
    }
    return keys.length;
  }

  async open(path: string): Promise<OpenedFile | null> {
    const key = this.key(path);
    try {
      const data = await readFile(this.local(key));
      return { stream: Readable.from([data]), size: data.length };
    } catch (err) {
      if (!missing(err)) throw err;
    }
    const data = this.bucket.get(key);
    return data === undefined ? null : { stream: Readable.from([data]), size: data.length };
  }

  async remove(path: string): Promise<{ localBytes: number }> {
    const key = this.key(path);
    this.pending.delete(key);
    if (this.bucket.delete(key)) {
      this.forgotten.push(key);
      return { localBytes: 0 };
    }
    try {
      const { size } = await stat(this.local(key));
      await unlink(this.local(key));
      return { localBytes: size };
    } catch (err) {
      if (missing(err)) return { localBytes: 0 };
      throw err;
    }
  }

  async localCopy(path: string): Promise<string> {
    const key = this.key(path);
    const data = this.bucket.get(key);
    if (data === undefined) return this.local(key);
    const copy = tenantFile(this.module, `tmp/remote-${String(this.offers.length)}`, this.root);
    await mkdir(dirname(copy), { recursive: true });
    await writeFile(copy, data);
    return copy;
  }

  async reofferAll(under?: string): Promise<number> {
    const top = tenantFilesDir(this.module, this.root);
    let count = 0;
    const walk = async (dir: string): Promise<void> => {
      for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const full = join(dir, entry.name);
        if (entry.isDirectory() && relative(top, full) !== "tmp") await walk(full);
        else if (entry.isFile()) {
          await this.offer(relative(top, full), (await stat(full)).size);
          count += 1;
        }
      }
    };
    await walk(under === undefined ? top : tenantFile(this.module, under, this.root));
    return count;
  }
}
