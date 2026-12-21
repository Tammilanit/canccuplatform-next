// The types of bus.mjs, for the test that checks its timeout (test/shutdown.test.ts).
export function xadd(
  tenant: string,
  module: string,
  type: string,
  data: Record<string, unknown>,
  at?: { host: string; port: number; timeoutMs: number },
): Promise<void>;
