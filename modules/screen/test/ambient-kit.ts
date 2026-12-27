/**
 * The Ambient layout's state as compose builds it, from the Pulse fixture's frame, with a claim
 * over its rail: the short box under the clock (test for #1644's crew message there).
 */
import { readFile } from "node:fs/promises";
import { buildRegions } from "../src/compose/build.js";
import { BUILT_IN_LAYOUTS } from "../src/compose/layouts.js";
import { ALL_LIVE, POOL_NOW, liveFacts, playing } from "./pool-facts.js";
import { claim } from "./box-fill-kit.js";

type Json = Record<string, unknown>;
const PULSE = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    landscape: Json;
  }
).landscape;

/** Ambient with `content` claimed as an announcement in its rail. */
export function ambientWith(content: Json): Json {
  const layout = BUILT_IN_LAYOUTS.find((l) => l.id === "ambient");
  if (layout === undefined) throw new Error("no Ambient layout");
  const { regions } = buildRegions({
    zone: { key: "main", layoutId: "ambient", regions: {} },
    windowLayoutId: null,
    themeLayouts: [],
    portrait: false,
    facts: { ...liveFacts(ALL_LIVE, 5), playing: playing(5) },
  });
  const rail = regions.find((r) => r.id === "rail") as unknown as Json | undefined;
  if (rail === undefined) throw new Error("Ambient has no rail");
  rail.claim = claim("rail", "announcement", content);
  return { ...structuredClone(PULSE), time: POOL_NOW.toISOString(), layout, regions };
}
