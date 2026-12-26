/**
 * `GET /internal/moments/readiness` (contracts/moments.md, Readiness, for admin; #1602): what
 * admin's "Before the doors open" asks of Moments. No story that is on points to something
 * removed: a run-of-show item (its `item` trigger names one id), a scene (a `scene` trigger or the
 * `scenes` and `not_scenes` conditions) or a place (the `zones` condition). Such a story is kept
 * as the organiser left it and plays nowhere or never, which nobody would see until the night.
 */
import type { FastifyInstance } from "fastify";
import { KitError, isTenantId, onlyAdminReadiness, readinessBody, withTenant } from "@lanstage/kit";
import type { ReadinessCheck, SqlClient } from "@lanstage/kit";
import type { AppDeps } from "../http.js";
import { loadScenes } from "../scene-store.js";
import type { Story } from "./model.js";
import { loadStories } from "./store.js";

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** What the event still has; a set that is null was never heard, so nothing is judged by it. */
export interface Known {
  items: Set<string> | null;
  scenes: Set<string>;
  zones: Set<string> | null;
}

/** Why a story points to something removed, in its own words; null when it points to nothing. */
export function removedOf(s: Story, known: Known): string | null {
  for (const t of s.triggers) {
    if (
      t.kind === "item" &&
      t.item_id !== null &&
      known.items !== null &&
      !known.items.has(t.item_id)
    )
      // prettier-ignore
      return "Its run-of-show item was removed, so it never plays.";
    if (t.kind === "scene" && !known.scenes.has(t.scene_key))
      return `Its scene ${t.scene_key} was removed.`;
  }
  const scene = [...s.conditions.scenes, ...s.conditions.not_scenes].find((k) => !known.scenes.has(k)); // prettier-ignore
  if (scene !== undefined) return `Its scene ${scene} was removed.`;
  const zone = known.zones === null ? undefined : s.conditions.zones.find((z) => !known.zones?.has(z)); // prettier-ignore
  if (zone !== undefined) return `Its place ${zone} was removed, so it never plays there.`;
  return null;
}

export function storiesCheck(stories: readonly Story[], known: Known): ReadinessCheck {
  const broken = stories
    .filter((s) => s.enabled)
    .map((s) => ({ name: s.name, why: removedOf(s, known) }))
    .filter((b): b is { name: string; why: string } => b.why !== null);
  const [one] = broken;
  let text = "No story points to something removed";
  let why = "";
  if (one !== undefined && broken.length === 1) {
    text = `${one.name} points to something removed`;
    why = one.why;
  } else if (broken.length > 1) {
    const n = WORDS[broken.length] ?? String(broken.length);
    text = `${n.charAt(0).toUpperCase()}${n.slice(1)} stories point to something removed`;
    const names = broken.map((b) => b.name);
    const last = names.pop() ?? "";
    why = `${names.join(", ")} and ${last}.`;
  }
  return {
    id: "moments.stories",
    name: "stories",
    severity: "minor",
    ready: broken.length === 0,
    text,
    why,
    read_right: "moments.read",
    fix: {
      href: "/moments/storyboards",
      label: "Fix the stories",
      right: "moments.settings.write",
    },
  };
}

async function known(c: SqlClient): Promise<Known> {
  const agenda = await c.query(
    `SELECT data FROM moments_sources WHERE kind = 'agenda' AND ref = ''`,
    [],
  );
  const items = (agenda.rows[0]?.data as { items?: { id?: unknown }[] } | undefined)?.items;
  const zones = await c.query(`SELECT zone_key FROM moments_zones`, []);
  return {
    items: Array.isArray(items) ? new Set(items.map((i) => String(i.id))) : null,
    scenes: new Set((await loadScenes(c)).scenes.map((s) => s.key)),
    // Screen's zones arrive by its events; before the first, no place is judged.
    zones: zones.rows.length === 0 ? null : new Set(zones.rows.map((r) => r.zone_key as string)),
  };
}

export function readinessRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get<{ Querystring: { tenant_id?: string } }>(
    "/internal/moments/readiness",
    async (request) => {
      onlyAdminReadiness(request.service);
      const tenant = request.query.tenant_id ?? "";
      const ctx = isTenantId(tenant) ? await deps.tenants.byId(tenant) : null;
      if (ctx === null) throw new KitError("No such event.", { status: 404, code: "not_found" });
      return withTenant(tenant, () =>
        deps.db.tenant(async (c) => {
          const doc = await loadStories(c);
          return readinessBody([storiesCheck(doc.stories, await known(c))]);
        }),
      );
    },
  );
}
