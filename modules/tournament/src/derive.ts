import type { Event } from "@canccu/kit";
import type { AppDeps } from "./http.js";

export function handleMatchesEvent(deps: AppDeps, event: Event): Promise<void> {
  deps.log.debug({ type: event.type }, "not applied yet");
  return Promise.resolve();
}
