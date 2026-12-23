/**
 * Moments' own switch for an event (`moments.enabled`, contracts/moments.md, Feature flags; #745).
 * Off, its pages answer "not at this event" (the emergency's excepted) and nothing scheduled starts
 * a moment: rules, scheduled announcements, stories and scenes. Nothing is deleted and a moment
 * that runs is not ended, so switching it on again finds everything as it was. A flag never saved
 * is on.
 */
import type { Event, TenantContext } from "@lanstage/kit";
import { moduleOn } from "@lanstage/kit";

export const momentsOn = (ctx: TenantContext): boolean => moduleOn(ctx, "moments");

/** How long the tick trusts a read of the flag; `tenants.flags.changed` drops it at once. */
const FRESH_MS = 5000;

/**
 * The flag for the tick and the consumer, which have no request to carry it: read by the event's
 * id, kept a few seconds, as the tick would otherwise ask the tenants module every second for every
 * event. A failed read keeps the last answer, or on: an outage of the tenants module must neither
 * fire what the organiser stopped nor stop a whole venue's Moments.
 */
export class MomentsSwitch {
  private readonly known = new Map<string, { on: boolean; at: number }>();
  constructor(
    private readonly byId: (tenant: string) => Promise<TenantContext | null>,
    private readonly clock: () => number = Date.now,
  ) {}

  async on(tenant: string): Promise<boolean> {
    const had = this.known.get(tenant);
    if (had !== undefined && this.clock() - had.at < FRESH_MS) return had.on;
    const ctx = await this.byId(tenant).catch(() => undefined);
    const on = ctx === undefined ? (had?.on ?? true) : ctx === null || momentsOn(ctx);
    this.known.set(tenant, { on, at: this.clock() });
    return on;
  }

  /** Feed the event's tenants events here: a flag change reaches the next tick, not 5 s later. */
  handleEvent(event: Event): void {
    if (event.source === "tenants" && event.tenant !== undefined) this.known.delete(event.tenant);
  }
}
