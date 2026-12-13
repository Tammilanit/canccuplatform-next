/**
 * One background step run for every event the module serves (main.ts): an event's error is
 * logged with the event and the loop goes on, so one broken event never stops the others' work.
 */
export async function eachTenant(
  tenants: Iterable<string>,
  log: { warn(obj: object, msg: string): void },
  failed: string,
  step: (tenant: string) => Promise<unknown>,
): Promise<void> {
  for (const tenant of tenants) {
    try {
      await step(tenant);
    } catch (err) {
      log.warn({ err, tenant }, failed);
    }
  }
}
