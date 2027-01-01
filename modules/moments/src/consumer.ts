/**
 * What Moments consumes (contracts/moments.md): Screen's placements and zones, archiving, and the
 * catalog events its rules and live sources follow. Each tenant event is handled in one tenant
 * transaction, whose override events the outbox sends after the commit. Handlers are idempotent:
 * events come at least once, and to every container.
 */
import type { Event, SqlClient } from "@lanstage/kit";
import { CREW_CUES } from "./cues/catalog.js";
import type { Db } from "./db.js";
import type { Engine } from "./engine.js";
import { applyClaims, claimsReportOf, newerClaims } from "./placements.js";
import { passZone } from "./air.js";
import { applyRules } from "./rules.js";
import type { FinalsNowReader } from "./rules-finals.js";
import { evaluateScenes, recordFact, storeAgenda } from "./scene-store.js";
import type { AgendaReader } from "./scene-store.js";
import { recordSource, refreshBound } from "./sources.js";
import { addZone } from "./store.js";
import { waitStories } from "./story/store.js";
import { storyEvent } from "./story/triggers.js";
import { archive, noteTenant, zoneRemoved } from "./tick.js";
import type { SceneTicker } from "./tick.js";

export const TENANT_STREAMS = [
  "screen",
  "tenants",
  "tournament",
  "pizza",
  "games",
  "agenda",
  "notify",
  "bot",
];

export interface ConsumerDeps {
  db: Db;
  engine: Engine;
  flush: () => Promise<unknown>;
  now: () => Date;
  /** The event's agenda, read again on each of its changes (scenes' agenda conditions). */
  agenda?: AgendaReader;
  /** The event's time zone for the scenes' time conditions; UTC without it. */
  timeZoneOf?: (tenant: string) => Promise<string>;
  /** The tick's scene pace: an agenda read that failed here is the tick's to read again. */
  scenes?: SceneTicker;
  /**
   * The event's flag `moments.enabled` (on without it, #745): off, no rule, story, scene or photo
   * sound starts; what ends a running moment still does, so one left on air ends on time.
   */
  momentsOn?: (tenant: string) => Promise<boolean>;
  /** The event's flag `pizza.enabled` (on without it): Food off starts no Food moment (#918). */
  foodOn?: (tenant: string) => Promise<boolean>;
  /**
   * How long "Pizza is here" holds the full screen: Screen's setting `food_full_minutes` (#1184),
   * read once per arrival; 5 without it.
   */
  foodFullMinutes?: (tenant: string) => Promise<number>;
  /** The bot's Finals read (#1723), read at each `bot.finals.*` news for its times and truth. */
  finalsNow?: FinalsNowReader;
}

/** One tenant event, run inside its tenant (the kit's subscribeTenants sets it). */
export async function handleTenantEvent(deps: ConsumerDeps, e: Event): Promise<void> {
  if (e.tenant === undefined) return;
  const now = deps.now();
  if (e.type === "tenants.status.changed") {
    if (e.data.to !== "archived") return;
    await archive(deps.db, deps.engine, e.tenant, now);
    await deps.flush();
    return;
  }
  if (e.type === "tenants.tenant.cloned") {
    const source = e.data.source_tenant_id;
    if (typeof source === "string" && TENANT_ID.test(source) && source !== e.tenant)
      await cloneFrom(deps.db, source, e.tenant);
    return;
  }
  if (e.source === "tenants") return;
  await noteTenant(deps.db, e.tenant);
  // Reads go before the transaction, so none holds it open while another module answers.
  const agenda =
    e.source === "agenda" && typeof e.data.agenda_version === "number" && deps.agenda
      ? await deps.agenda(e.tenant).catch(() => {
          // Else the old agenda stays until its next edit: the tick reads only what it never read.
          deps.scenes?.read.delete(e.tenant as string);
          return null;
        })
      : null;
  const timeZone = (await deps.timeZoneOf?.(e.tenant)) ?? "UTC";
  // Food off: an order's events still end its moments, but start none, as the bot posts nothing.
  const on = (await deps.momentsOn?.(e.tenant)) !== false;
  const food = e.source !== "pizza" || (await deps.foodOn?.(e.tenant)) !== false;
  const foodFull =
    e.type === "pizza.order.arrived" ? await deps.foodFullMinutes?.(e.tenant).catch(() => undefined) : undefined; // prettier-ignore
  const finals = e.type.startsWith("bot.finals.") ? await deps.finalsNow?.(e.tenant).catch(() => undefined) : undefined; // prettier-ignore
  // Admin's settings too: the rules and stories below ask the engine again, from what it holds.
  await deps.engine.language();
  await deps.db.tenant(async (c) => {
    // Any event may start a story: it waits out a test-run cleanup in flight (#1168).
    await waitStories(c);
    let scenes = false;
    if (e.type === "screen.claims.changed") {
      const report = claimsReportOf(e.data);
      if (report !== null && (await newerClaims(c, report.zone_key, e, false)))
        await applyClaims(c, report, now, deps.engine);
    } else if (e.type === "screen.zone.saved" && typeof e.data.zone_key === "string") {
      await addZone(c, e.data.zone_key);
      // A new zone gets every moment that names all zones (contracts/moments.md, #777).
      await passZone(c, deps.engine, e.data.zone_key, now);
      scenes = true;
    } else if (e.type === "screen.zone.removed" && typeof e.data.zone_key === "string") {
      await zoneRemoved(c, deps.engine, e.data.zone_key, now);
    } else if (e.type === "screen.photo.added" && typeof e.data.photo_id === "string") {
      // An archived event is read-only (E10): no sound, no story run.
      if (await isArchived(c, e.tenant as string)) return;
      // A new photo's sound is a Moments cue (contracts/screen.md, A new photo); Screen draws its
      // pop. One container decides it, else each would log it (#657).
      const id = e.data.photo_id;
      if (on && (await deps.engine.sound?.claim(e.id)))
        await deps.engine.fireCue(
          c,
          { cue: CREW_CUES.photo, zones: [], key: `photo:${id}`, source: id },
          now,
        );
      // Off, the photo still counts toward the stories' milestones, but starts no story.
      await storyEvent({ c, engine: deps.engine, now }, e, on);
    } else if (e.source !== "screen") {
      // An archived event is read-only (E10): no rule starts or renews a moment on it.
      if (await isArchived(c, e.tenant as string)) return;
      if (agenda !== null) await storeAgenda(c, agenda);
      scenes = (await recordFact(c, e)) || agenda !== null;
      const touched = await recordSource(c, e);
      await applyRules(c, deps.engine, e, now, food, foodFull, on, finals);
      await storyEvent({ c, engine: deps.engine, now }, e, food && on);
      if (touched !== null) await refreshBound(c, deps.engine, touched, now);
    }
    // Off, the zones keep the scene they had; the tick puts them in theirs again once it is on.
    if (scenes && on) await evaluateScenes(c, deps.engine.outbox, { timeZone, now });
  });
  await deps.flush();
}

async function isArchived(c: SqlClient, tenant: string): Promise<boolean> {
  const { rows } = await c.query(
    `SELECT 1 FROM moments_tenants WHERE tenant_id = $1 AND archived_at IS NOT NULL`,
    [tenant],
  );
  return rows.length > 0;
}

/**
 * Screen's zone events replayed from the start of each stream at every boot, so zones saved while
 * Moments was down or before it ran are known (moments with every zone narrow to them, D3). Only
 * the set of zones changes here: a past removal must never end a moment running now; the live
 * subscription (handleTenantEvent) ends moments on a zone removed now. Claims reports newer than
 * the last applied on their zone are the ones Screen sent while Moments was down (E2): without
 * them a moment placed meanwhile would run out its patience on screen.
 */
export async function handleZoneReplay(deps: ConsumerDeps, e: Event): Promise<void> {
  const zone = e.data.zone_key;
  if (e.tenant === undefined || typeof zone !== "string") return;
  if (e.type === "screen.claims.changed") {
    const report = claimsReportOf(e.data);
    if (report === null) return;
    await deps.db.tenant(async (c) => {
      if (await newerClaims(c, zone, e, true))
        await applyClaims(c, report, deps.now(), deps.engine);
    });
    await deps.flush();
  } else if (e.type === "screen.zone.saved") {
    await noteTenant(deps.db, e.tenant);
    await deps.db.tenant((c) => addZone(c, zone));
  } else if (e.type === "screen.zone.removed") {
    await deps.db.tenant((c) => c.query(`DELETE FROM moments_zones WHERE zone_key = $1`, [zone]));
  }
}

const TENANT_ID = /^[a-z][a-z0-9-]{2,31}$/;

/**
 * Clone with an event (D22): the source's priorities with their airtime and times (#1490), rules,
 * scenes, announcement templates and stories become the new event's, where it has none of its own
 * yet (scenes it never saved count as none). Never the history, the live moments, an announcement
 * or a zone's scene. The tenants module checked the series and the caller before it emitted
 * `tenants.tenant.cloned`; the event comes at least once, so the copy is idempotent.
 */
async function cloneFrom(db: Db, source: string, target: string): Promise<void> {
  await db.global(async (c) => {
    // The app role is bound by RLS: each side is read and written with its own tenant set.
    await c.query(`SELECT set_config('lanstage.tenant', $1, true)`, [source]);
    const priorities = (
      await c.query(`SELECT event_order, zone_orders, airtime, times FROM moments_priorities`, [])
    ).rows;
    const rules = (await c.query(`SELECT rule_id, settings FROM moments_rules`, [])).rows;
    const scenes = (await c.query(`SELECT scenes FROM moments_scenes`, [])).rows;
    const templates = (
      await c.query(`SELECT key, name, title, body, level FROM moments_announcement_templates`, [])
    ).rows;
    const stories = (await c.query(`SELECT stories, settings FROM moments_stories`, [])).rows;
    await c.query(`SELECT set_config('lanstage.tenant', $1, true)`, [target]);
    for (const p of priorities) {
      await c.query(
        `INSERT INTO moments_priorities (event_order, zone_orders, airtime, times, revision)
         VALUES ($1, $2, $3, $4, 0) ON CONFLICT DO NOTHING`,
        [p.event_order, p.zone_orders, p.airtime, p.times],
      );
    }
    for (const r of rules) {
      await c.query(
        `INSERT INTO moments_rules (rule_id, settings, revision) VALUES ($1, $2, 0)
         ON CONFLICT DO NOTHING`,
        [r.rule_id, r.settings],
      );
    }
    for (const s of scenes) {
      await c.query(
        `INSERT INTO moments_scenes (scenes, revision) VALUES ($1, 0)
         ON CONFLICT (tenant_id) DO UPDATE SET scenes = EXCLUDED.scenes
         WHERE moments_scenes.revision = 0`,
        [JSON.stringify(s.scenes)],
      );
    }
    // The stories with their on/off and settings (SD8); never a run or the event's facts. Over
    // the presets a tick may have copied first (revision 0), as the scenes.
    for (const st of stories) {
      await c.query(
        `INSERT INTO moments_stories (stories, settings, event, revision) VALUES ($1, $2, '{}', 1)
         ON CONFLICT (tenant_id) DO UPDATE SET stories = EXCLUDED.stories,
           settings = EXCLUDED.settings, revision = EXCLUDED.revision
         WHERE moments_stories.revision = 0`,
        [JSON.stringify(st.stories), JSON.stringify(st.settings)],
      );
    }
    for (const t of templates) {
      await c.query(
        `INSERT INTO moments_announcement_templates (key, name, title, body, level, revision)
         VALUES ($1, $2, $3, $4, $5, 1) ON CONFLICT DO NOTHING`,
        [t.key, t.name, t.title, t.body, t.level],
      );
    }
  });
}

/** Platform events: a deleted event's rows, a deleted user's name in the history. */
export async function handlePlatformEvent(deps: ConsumerDeps, e: Event): Promise<void> {
  if (e.type === "tenants.tenant.deleted" && typeof e.data.tenant_id === "string") {
    const tenant = e.data.tenant_id;
    await deps.db.global(async (c) => {
      // The app role is bound by RLS; a deleted event's rows go with the tenant set to it.
      await c.query(`SELECT set_config('lanstage.tenant', $1, true)`, [tenant]);
      for (const table of [
        "moment_placements",
        "moment_overrides",
        "moments",
        "moments_zones",
        "moments_priorities",
        "moments_rules",
        "moments_sources",
        "moments_history",
        "moments_idempotency",
        "moments_outbox",
        "moments_sound_settings",
        "moments_cues",
        "moments_sounds",
        "moments_sound_zones",
        "moments_sound_sources",
        "moments_sound_log",
        "moments_scenes",
        "moments_scene_zones",
        "moments_scene_crew",
        "moments_checkins",
        "moments_announcements",
        "moments_announcement_templates",
        "moments_stories",
        "moments_story_runs",
        "moments_story_marks",
        "moments_rule_retries",
        "moments_claims_marks",
      ]) {
        await c.query(`DELETE FROM ${table}`, []);
      }
      await c.query(`DELETE FROM moments_tenants WHERE tenant_id = $1`, [tenant]);
      await c.query(`DELETE FROM moments_outbox_tenants WHERE tenant_id = $1`, [tenant]);
    });
  } else if (e.type === "tenants.user.deleted" && typeof e.data.user_id === "string") {
    const user = e.data.user_id;
    const tenants = await deps.db.global(async (c) => {
      const { rows } = await c.query(`SELECT tenant_id FROM moments_tenants`, []);
      return rows.map((r) => r.tenant_id as string);
    });
    for (const tenant of tenants) {
      await deps.db.global(async (c) => {
        await c.query(`SELECT set_config('lanstage.tenant', $1, true)`, [tenant]);
        await forgetUser(c, user);
      });
    }
  }
}

/** The person's name in a `why` ("Demo Crew · spotlight") replaced, the action kept. */
const ANONYMOUS_WHY = `'A person' || substring(why from position(' · ' in why))`;

/**
 * Removes a person's name and id from the history and the moments: the rows they acted on, and
 * every row of a moment they started, whose `why` names them.
 */
export async function forgetUser(
  c: { query: (text: string, values: unknown[]) => Promise<unknown> },
  user: string,
): Promise<void> {
  await c.query(
    `UPDATE moments_history SET why = ${ANONYMOUS_WHY}
     WHERE origin IN ('crew', 'emergency')
       AND moment_id IN (SELECT id FROM moments WHERE actor_user_id = $1)`,
    [user],
  );
  // A story's rows of a person's take or test-fire name them in `why` too (#114).
  await c.query(
    `UPDATE moments_history SET why = ${ANONYMOUS_WHY}
     WHERE actor_user_id = $1 AND action IN ('round_started', 'round_skipped', 'loop_ended', 'not_fired')`,
    [user],
  );
  await c.query(
    `UPDATE moments_history SET actor_user_id = NULL, actor_name = NULL WHERE actor_user_id = $1`,
    [user],
  );
  await c.query(
    `UPDATE moments_story_runs SET actor_user_id = NULL, actor_name = NULL, why = ${ANONYMOUS_WHY}
     WHERE actor_user_id = $1`,
    [user],
  );
  await c.query(
    `UPDATE moments_announcements SET actor_user_id = NULL, actor_name = NULL WHERE actor_user_id = $1`,
    [user],
  );
  await c.query(
    `UPDATE moments SET actor_user_id = NULL, actor_name = NULL,
       why = CASE WHEN origin IN ('crew', 'emergency') THEN ${ANONYMOUS_WHY} ELSE why END
     WHERE actor_user_id = $1`,
    [user],
  );
}
