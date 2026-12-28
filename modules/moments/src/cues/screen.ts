/**
 * What Moments asks Screen (contracts/screen.md, For Moments): a zone's energy and its sound
 * screen, an `audio` asset the library links, the event's images for the crew spotlight's
 * photo picker, the zones' names the pages show (#638), the layouts the Scenes editor picks from
 * (#1705), and Pizza is here's full-screen hold (#1184). Through Screen's internal paths with the kit's service identity; Moments never reads
 * Screen's data.
 */
import type { ServiceIdentity } from "@lanstage/kit";
import type { Energy } from "./decide.js";

export interface ZoneSoundStatus {
  energy: Energy;
  /** The zone's sound screen, or null when sound is off on the zone or it names none. */
  device: { id: string; name: string; online: boolean; audio_unlocked: boolean | null } | null;
}

/**
 * The energy the sound gates read: the zone's, else `quiet` when Screen does not answer (#660,
 * fail closed). Moments cannot tell quiet hours without Screen, so a timed-out read must not let a
 * sound through them; urgent, the emergency's own sound, still passes `quiet`.
 */
export const gateEnergy = (status: ZoneSoundStatus | null): Energy => status?.energy ?? "quiet";

export interface AudioAsset {
  id: string;
  kind: string;
  title: string;
  url: string;
  size_bytes: number | null;
  duration_seconds: number | null;
}

export interface ScreenImage {
  id: string;
  title: string;
  /** The file under `/api/screen/files/`, as the screens load it. */
  url: string;
}

/** A layout as Studio offers it: its name and its boxes, for a small picture (#1705). */
export interface LayoutChoice {
  id: string;
  name: string;
  aspect: string;
  grid: { columns: number; rows: number };
  areas: { column: number; row: number; columns: number; rows: number }[];
}

const isLayout = (v: unknown): v is LayoutChoice => {
  const l = v as Partial<LayoutChoice> | null;
  return (
    typeof l === "object" &&
    l !== null &&
    typeof l.id === "string" &&
    typeof l.name === "string" &&
    typeof l.aspect === "string" &&
    typeof l.grid?.columns === "number" &&
    typeof l.grid.rows === "number" &&
    Array.isArray(l.areas)
  );
};

export interface ScreenClient {
  /** Null when Screen does not know the zone or does not answer. */
  zoneSound(tenant: string, zone: string): Promise<ZoneSoundStatus | null>;
  /** Null when the event has no such asset. */
  asset(tenant: string, assetId: string): Promise<AudioAsset | null>;
  /** The event's images, newest first; none when Screen does not answer. */
  images(tenant: string): Promise<ScreenImage[]>;
  /** The event's zones with their names; none when Screen does not answer. */
  zones(tenant: string): Promise<{ key: string; name: string }[]>;
  /** The layouts Studio offers, in its order; null when Screen does not answer. */
  layouts(tenant: string): Promise<LayoutChoice[] | null>;
  /** An image's bytes for its thumbnail; null when the event has no such image. */
  image(tenant: string, assetId: string): Promise<{ type: string; body: Buffer } | null>;
  /**
   * How long Pizza is here holds the full screen, minutes: Screen's setting `food_full_minutes`,
   * which admin gives only to Screen (#1184). Rejects when Screen does not answer with a number.
   */
  foodFullMinutes(tenant: string): Promise<number>;
}

const ENERGIES = new Set(["party", "lively", "calm", "quiet"]);

export function screenClient(
  screenUrl: string,
  service: ServiceIdentity,
  fetchFn: typeof fetch = fetch,
): ScreenClient {
  const base = screenUrl.replace(/\/+$/, "");
  const ask = async (path: string, tenant: string): Promise<Response | null> => {
    const res = await fetchFn(`${base}${path}?tenant_id=${encodeURIComponent(tenant)}`, {
      headers: service.headers("screen"),
      // A sound decides within a request or the tick: a slow Screen must not hold either.
      signal: AbortSignal.timeout(1500),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`screen answered ${String(res.status)}`);
    return res;
  };
  const get = async (path: string, tenant: string): Promise<unknown> =>
    (await ask(path, tenant))?.json() ?? null;
  return {
    async zoneSound(tenant, zone) {
      try {
        const v = (await get(
          `/internal/screen/zones/${encodeURIComponent(zone)}/sound`,
          tenant,
        )) as ZoneSoundStatus | null;
        return v !== null && ENERGIES.has(v.energy) ? v : null;
      } catch {
        return null;
      }
    },
    async asset(tenant, assetId) {
      return (await get(
        `/internal/screen/assets/${encodeURIComponent(assetId)}`,
        tenant,
      )) as AudioAsset | null;
    },
    async images(tenant) {
      try {
        const v = (await get("/internal/screen/images", tenant)) as {
          images?: ScreenImage[];
        } | null;
        return v?.images ?? [];
      } catch {
        return [];
      }
    },
    async zones(tenant) {
      try {
        const v = (await get("/internal/screen/zones", tenant)) as {
          zones?: { key: string; name: string }[];
        } | null;
        return v?.zones ?? [];
      } catch {
        return [];
      }
    },
    async layouts(tenant) {
      try {
        const v = (await get("/internal/screen/layouts", tenant)) as { layouts?: unknown } | null;
        return Array.isArray(v?.layouts) ? v.layouts.filter(isLayout) : null;
      } catch {
        return null;
      }
    },
    async foodFullMinutes(tenant) {
      const v = (await get("/internal/screen/food-hold", tenant)) as {
        food_full_minutes?: unknown;
      } | null;
      const minutes = v?.food_full_minutes;
      if (typeof minutes !== "number") throw new Error("screen gave no food hold");
      return minutes;
    },
    async image(tenant, assetId) {
      const res = await ask(`/internal/screen/images/${encodeURIComponent(assetId)}`, tenant);
      if (res === null) return null;
      return {
        type: res.headers.get("content-type") ?? "application/octet-stream",
        body: Buffer.from(await res.arrayBuffer()),
      };
    },
  };
}
