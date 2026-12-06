// Types for fixture.mjs, which runs as plain JavaScript inside the stack's containers: the part the
// unit tests use.
interface ZonesApi {
  call: (
    method: string,
    path: string,
    options?: { body?: unknown },
  ) => Promise<{ status: number; body: unknown }>;
}
export function portraitLikeOwn(demo: ZonesApi): Promise<() => Promise<void>>;
export function withQuickVenueRail<T>(demo: ZonesApi, fn: () => Promise<T>): Promise<T>;
