import { describe, expect, it } from "vitest";
import { timelineFields } from "../src/compose/timeline.js";
import { aroundNow } from "./stack/day.mjs";
import { unitsOf } from "./stack/coming-hours.mjs";
import { STAGE_FRAMES, withStageLife } from "./stack/living-stage.mjs";

const hm = (zone: string) => (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(Date.parse(iso));

/** The main zone's Pulse as the server composed it in UTC: the coming hours in the rail. */
function pulse() {
  const now = Date.now();
  const area = { column: 9, row: 2, columns: 4, rows: 6 };
  const view = timelineFields(aroundNow(now), {
    nowMs: now,
    timeZone: "UTC",
    zoneKey: undefined,
    unitsWide: unitsOf(area.columns),
    orders: [],
    time: hm("UTC"),
  });
  if (view === null) throw new Error("the fixture left the coming hours empty");
  return {
    tenant: { time_zone: "UTC" },
    theme: {},
    display: {},
    regions: [
      {
        id: "rail",
        role: "rail",
        area,
        widgets: [{ widget: "agenda_timeline", view: { ...view, qr: null, empty: false } }],
      },
    ],
  };
}

type Line = { ticks: { text: string }[]; items: { range_text: string; starts_at: string }[] };

describe("withStageLife", () => {
  it("draws the coming hours on the frame's clock, not the server's (#981)", () => {
    const s = withStageLife("living-day")(pulse());
    const hour = STAGE_FRAMES["living-day"]?.[0]?.hour ?? -1;
    const line = s.regions[0]?.widgets[0]?.view as unknown as Line;
    expect(line.ticks[0]?.text).toBe(`${String(hour).padStart(2, "0")}:00`);
    const first = line.items[0];
    expect(first?.range_text.startsWith(hm(s.tenant.time_zone)(first.starts_at))).toBe(true);
  });
});
