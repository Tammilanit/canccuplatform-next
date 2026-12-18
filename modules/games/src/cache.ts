/**
 * The event's ordered catalogue in Valkey (O4): one copy per event and `catalogue_version`, so a
 * change of the catalogue is a new key. Its short life lets player-time move the order between
 * changes. A cache that does not answer is a miss: reads go to Postgres.
 */
import { Valkey } from "iovalkey";

export interface Cache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlMs: number): Promise<void>;
  close(): Promise<void>;
}

export const CATALOGUE_TTL_MS = 60_000;

export class ValkeyCache implements Cache {
  constructor(private readonly client: Valkey) {}

  static fromUrl(url: string): ValkeyCache {
    const client = new Valkey(url, { maxRetriesPerRequest: 1 });
    client.on("error", () => undefined);
    return new ValkeyCache(client);
  }

  async get(key: string): Promise<string | null> {
    try {
      return await this.client.get(key);
    } catch {
      return null;
    }
  }
  async set(key: string, value: string, ttlMs: number): Promise<void> {
    try {
      await this.client.set(key, value, "PX", ttlMs);
    } catch {
      // A cache that is down is only a miss.
    }
  }
  async close(): Promise<void> {
    await this.client.quit().catch(() => undefined);
  }
}

/** Tests and a stack without Valkey: a map with the same lifetimes. */
export class MemoryCache implements Cache {
  readonly values = new Map<string, { value: string; until: number }>();
  constructor(private readonly now: () => number = Date.now) {}
  get(key: string): Promise<string | null> {
    const hit = this.values.get(key);
    return Promise.resolve(hit !== undefined && hit.until > this.now() ? hit.value : null);
  }
  set(key: string, value: string, ttlMs: number): Promise<void> {
    this.values.set(key, { value, until: this.now() + ttlMs });
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}
