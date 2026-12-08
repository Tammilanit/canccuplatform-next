// Types for coming-hours.mjs, which runs as plain JavaScript in the screenshot run.
/** A box `columns` of 12 wide in the look's unit, as layouts.ts's `unitsWide` counts it. */
export function unitsOf(columns: number): number;
export function withComingHours<
  S extends {
    tenant: { time_zone: string };
    zone?: { key: string };
    regions: { role?: string | null; area?: { columns: number }; widgets: unknown[] }[];
  },
>(s: S, short?: boolean): S;
