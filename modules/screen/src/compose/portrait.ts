/** Whether a device draws portrait, from the viewport its last heartbeat reported (health.ts). */
import { healthOf } from "../health.js";
import type { Kv } from "../kv.js";

export async function isPortrait(kv: Kv, deviceId: string, nowMs: number): Promise<boolean> {
  const view = (await healthOf(kv, [deviceId], nowMs)).get(deviceId);
  const viewport = view?.viewport as { width: number; height: number } | undefined;
  return viewport !== undefined && viewport.height > viewport.width;
}
