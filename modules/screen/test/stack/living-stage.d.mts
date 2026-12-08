// Types for living-stage.mjs, which runs as plain JavaScript in the screenshot run.
export const STAGE_FRAMES: Record<string, { hour: number; part: string; look: string }[]>;
export function withStageLife(
  view: string,
): <S extends { tenant: { time_zone: string } }>(s: S) => S;
