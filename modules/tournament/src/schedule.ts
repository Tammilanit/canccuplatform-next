import type { AppDeps } from "./http.js";

export function runSchedule(deps: AppDeps, tenant: string): Promise<void> {
  deps.log.debug({ tenant }, "nothing scheduled yet");
  return Promise.resolve();
}
