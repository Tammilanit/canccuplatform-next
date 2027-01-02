/**
 * Finals news in the main spot (#1723; contracts/moments.md, Built-in rules; decision 0037 point
 * 6): a new season, the teams drawn and every result each bring one short card to the hero, and
 * nothing else does. One card per season (its `dedupe_key`), so newer news replaces a card that
 * waits or is on air. The card's words are Screen's, from its own read of the bot (the card shows
 * the teams as they are now); the content names only the news and where it is.
 *
 * Its own module, as the pizza rule's: the times come from the bot's read (the Finals tab), quiet
 * hours start none, the event's own tournament window defers one (kept up to the class's
 * stale_after, then dropped), and a check every 10 s ends a card that is no longer true.
 */
import type { Event, SqlClient } from "@lanstage/kit";
import type { Language } from "@lanstage/kit/i18n";
import type { Engine } from "./engine.js";
import { slotsOf } from "./air-store.js";
import { words } from "./i18n/catalog.js";
import type { RuleSettings } from "./rules.js";
import { agendaItems } from "./scene-store.js";
import { itemRuns } from "./scene-eval.js";
import type { AgendaItem } from "./scene-eval.js";
import { loadOrders, lockRunningByKey, runningMoments } from "./store.js";
import type { MomentRow } from "./store.js";
import { CHAMPION_RULE, QUIET_KEEP_MS, championContent, retime, unseenZones } from "./rules-finals-champion.js"; // prettier-ignore

type News = "open" | "drawn" | "result" | "champions";
type Data = Record<string, unknown>;
const obj = (v: unknown): Data => (typeof v === "object" && v !== null ? (v as Data) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

const NEWS: Readonly<Record<string, { rule: string; news: News }>> = {
  "bot.finals.signup_opened": { rule: "finals_open", news: "open" },
  "bot.finals.teams_drawn": { rule: "finals_drawn", news: "drawn" },
  "bot.finals.match_decided": { rule: "finals_decided", news: "result" },
  // #1724: the whole screen (rules-finals-champion.ts).
  "bot.finals.champions": { rule: CHAMPION_RULE, news: "champions" },
};
/** What makes a card untrue at once (contracts/finals.md, A corrected result). */
const ENDS = new Set(["bot.finals.result_undone", "bot.finals.cancelled"]);

export const FINALS_RULE_IDS = Object.values(NEWS).map((n) => n.rule);

/**
 * Each rule's template, chain, time and cue. The time is used only while the bot does not answer:
 * the Finals tab's times win (FinalsNow.screens). The champions have the tournament's champion's
 * whole screen without its rail, so a moment never steps down from it (the arbiter's "hero first,
 * then a smaller box"), and its card's sound.
 */
const PRESETS: Readonly<
  Record<News, { template: string; regions: string[]; ttl: number; cue: string | null }>
> = {
  // prettier-ignore
  open: { template: "finals_card", regions: ["hero"], ttl: 180, cue: "strip.finals_open" },
  drawn: { template: "finals_card", regions: ["hero"], ttl: 180, cue: "strip.finals_start" },
  result: { template: "finals_card", regions: ["hero"], ttl: 90, cue: null },
  champions: { template: "finals_champion", regions: ["full", "hero"], ttl: 180, cue: "tournament.post" }, // prettier-ignore
};

/** The four rules' definitions, for rules.ts's list; their moments are this module's. */
export const FINALS_RULES = Object.entries(NEWS).map(([type, { rule, news }]) => ({
  id: rule,
  on: [type],
  ends: [...ENDS],
  templates: [PRESETS[news].template],
  defaults: {
    template: PRESETS[news].template,
    class: "finals" as const,
    regions: PRESETS[news].regions,
    ttl_seconds: PRESETS[news].ttl,
    cue: PRESETS[news].cue,
  },
  ref: (d: Data) => str(obj(d.season).id) ?? "",
  content: () => ({}),
  own: true,
}));

/** The bot's read (`GET /internal/bot/finals`) as far as the rules use it. */
export interface FinalsNow {
  season: { id: string; state: string } | null;
  screens: { signup_minutes?: number; teams_minutes?: number; result_seconds?: number; champions_minutes?: number }; // prettier-ignore
}
/** null: Finals is off at the event; undefined: the bot did not answer (nothing is ended then). */
export type FinalsNowReader = (tenant: string) => Promise<FinalsNow | null | undefined>;

const key = (season: string) => `finals:${season}`;
const PENDING = "finals_pending";

/** A public, scheduled item of `kind` runs at `at` (any zone's: the hall hears one screen). */
function runs(items: readonly AgendaItem[], kind: string, at: number): boolean {
  return items.some((i) => {
    if (i.kind !== kind || i.visibility !== "public" || (i.status ?? "scheduled") !== "scheduled") return false; // prettier-ignore
    return itemRuns(i, at);
  });
}

const TITLES = {
  open: "rule.finals_card.open",
  drawn: "rule.finals_card.drawn",
  result: "rule.finals_card.result",
  champions: "rule.finals_card.champions",
} as const;

interface Card {
  rule: string;
  news: News;
  at: string;
  event_id: string;
  content: Data;
  /** Champions kept for quiet hours' end: they may wait up to 12 hours (#1724). */
  quiet?: boolean;
}

function cardOf(e: Event, n: { rule: string; news: News }, season: string, lang: Language): Card {
  const round = obj(e.data.round);
  const match = obj(e.data.match);
  const say = words(lang);
  return {
    rule: n.rule,
    news: n.news,
    at: e.time,
    event_id: e.id,
    content: {
      news: n.news,
      season,
      // The On air page's and the history's name for it; the screen draws Screen's words.
      title: say(TITLES[n.news], { season: str(obj(e.data.season).name) ?? "" }),
      ...(n.news === "result" ? { round: num(round.round), match: str(match.id), game: num(match.game) } : {}), // prettier-ignore
      ...(n.news === "champions" ? { wait_from: e.time } : {}),
    },
  };
}

function ttlOf(c: Card, s: RuleSettings, read: FinalsNow | undefined): number {
  const t = read?.screens;
  const v = c.news === "open" ? num(t?.signup_minutes) : c.news === "drawn" ? num(t?.teams_minutes) : c.news === "champions" ? num(t?.champions_minutes) : num(t?.result_seconds); // prettier-ignore
  if (v === null) return s.ttl_seconds;
  return c.news === "result" ? v : v * 60;
}

async function show(
  c: SqlClient,
  engine: Engine,
  s: RuleSettings,
  season: string,
  card: Card,
  read: FinalsNow | undefined,
  now: Date,
): Promise<void> {
  // News of another kind is a card of its own: its rule, its time and its cue (a renewal would
  // keep the old card's and play no cue). Newer news of the same kind renews the card.
  const was = await lockRunningByKey(c, key(season));
  const ttl = ttlOf(card, s, read);
  // The champions' bar spans their hold; after quiet hours their wait starts at their end.
  const content = card.news === "champions" ? championContent(card.content, ttl, now, card.quiet === true ? now.toISOString() : String(card.content.wait_from)) : card.content; // prettier-ignore
  if (was !== null && was.rule_id !== card.rule) await engine.end(c, was, "preempted", null, now);
  // prettier-ignore
  await engine.request(
    c,
    {
      class: s.class,
      template: s.template,
      content,
      origin: "rule",
      rule_id: card.rule,
      why: `rule: bot.finals (${card.news})`,
      regions: s.regions,
      ttl_seconds: ttl,
      zones: s.zones,
      source: { module: "bot", event_id: card.event_id, ref: season },
      dedupe_key: key(season),
      binding: null,
      cue: s.cue,
      happening: null,
    },
    now,
  );
}

/** The card kept aside for the window; the newer news wins, whichever is kept first. */
async function keep(c: SqlClient, season: string, card: Card | null): Promise<void> {
  if (card === null) {
    await c.query(`DELETE FROM moments_sources WHERE kind = $1 AND ref = $2`, [PENDING, season]);
    return;
  }
  await c.query(
    `INSERT INTO moments_sources (kind, ref, data, revision) VALUES ($1, $2, $3, 0)
     ON CONFLICT (tenant_id, kind, ref) DO UPDATE SET data = EXCLUDED.data
     WHERE (moments_sources.data->>'at')::timestamptz <= (EXCLUDED.data->>'at')::timestamptz`,
    [PENDING, season, JSON.stringify(card)],
  );
}

/** A queued moment as the card kept aside; its news is as old as the moment's last fresh news. */
function asideOf(m: MomentRow): Card {
  const news = m.content.news as News;
  return {
    rule: m.rule_id ?? "",
    news,
    at: (m.fresh_at ?? m.starts_at).toISOString(),
    event_id: m.source.event_id ?? "",
    content: m.content,
  };
}

const staleMs = async (c: SqlClient) => (await loadOrders(c)).air.stale_after_ms.finals;
/**
 * Finals off, another season or a cancelled one; and a sign-up card once sign-up is over, so it
 * never holds the main spot for news nobody can act on.
 */
function untrue(read: FinalsNow | null | undefined, season: string | null, news: unknown): boolean {
  if (read === undefined) return false;
  if (read === null || read.season === null || read.season.id !== season) return true;
  if (news === "champions" && read.season.state !== "finished") return true;
  return read.season.state === "cancelled" || (news === "open" && read.season.state !== "register");
}

/** A `bot.finals.*` event: a card, a deferred one, one ended, or nothing. */
export async function finalsMoments(
  c: SqlClient,
  engine: Engine,
  e: Event,
  now: Date,
  rules: readonly (RuleSettings & { rule_id: string })[],
  read: FinalsNow | null | undefined,
  on: boolean,
  lang: Language,
): Promise<void> {
  const season = str(obj(e.data.season).id);
  if (!e.type.startsWith("bot.finals.") || season === null) return;
  if (ENDS.has(e.type)) {
    await keep(c, season, null);
    const m = await lockRunningByKey(c, key(season));
    if (m !== null) await engine.end(c, m, "source_ended", null, now);
    return;
  }
  const n = NEWS[e.type];
  const s = rules.find((r) => r.rule_id === n?.rule);
  if (n === undefined || s === undefined || !on || !s.enabled) return;
  // Told after the app was away half an hour or more (contracts/finals.md, Late news): it
  // happened while nobody could see it, so it is old news however fresh its time.
  if (e.data.late === true) return;
  // After a break (a restart, a replay, the app's return) old news is no news: past the time a
  // card may wait, it would have gone stale waiting anyway.
  if (!(now.getTime() - Date.parse(e.time) < (await staleMs(c)))) return;
  if (untrue(read, season, n.news)) return;
  const items = await agendaItems(c);
  const card = cardOf(e, n, season, lang);
  if (runs(items, "quiet_hours", now.getTime())) {
    // Champions decided in quiet hours get the whole screen when they end (#1724).
    if (n.news === "champions") await keep(c, season, { ...card, quiet: true });
    return;
  }
  if (runs(items, "tournament", now.getTime())) {
    await keep(c, season, card);
    return;
  }
  await keep(c, season, null);
  await show(c, engine, s, season, card, read ?? undefined, now);
}

/** Whether the check below has anything to look at, so the bot is read only then. */
export async function finalsDue(c: SqlClient): Promise<boolean> {
  const { rows } = await c.query(
    `SELECT (EXISTS (SELECT 1 FROM moments WHERE ended_at IS NULL AND rule_id = ANY($1))
      OR EXISTS (SELECT 1 FROM moments_sources WHERE kind = $2)) AS due`,
    [FINALS_RULE_IDS, PENDING],
  );
  return rows[0]?.due === true;
}

/**
 * Not yet on the screen: a card with no on-air time anywhere; the champions never placed on any
 * zone, since behind a higher full screen they are granted and hidden at once.
 */
async function notYetOn(c: SqlClient, m: MomentRow, champion: boolean): Promise<boolean> {
  if (champion) {
    const { rows } = await c.query(
      `SELECT 1 FROM moment_placements WHERE moment_id = $1 AND placed_once LIMIT 1`,
      [m.id],
    );
    return rows.length === 0;
  }
  return (await slotsOf(c, m.id)).every((s) => s.played_ms === 0 && s.on_air_since === null);
}

/**
 * The champions' own check (#1724): a change on the Finals tab re-times them at once; a zone that
 * never placed them within stale_after of their wait's start ends them there. True once ended.
 */
async function championTick(
  c: SqlClient,
  engine: Engine,
  m: MomentRow,
  read: FinalsNow | null | undefined,
  now: Date,
  stale: number,
): Promise<boolean> {
  const minutes = num(read?.screens.champions_minutes);
  if (minutes !== null) await retime(c, engine, m, minutes * 60, now);
  const zones = await unseenZones(c, m, now, stale);
  for (const zone of zones) await engine.end(c, m, "stale", null, now, zone);
  if (zones.length === 0) return false;
  const { rows } = await c.query(`SELECT ended_at FROM moments WHERE id = $1`, [m.id]);
  return rows[0]?.ended_at != null;
}

/** The Finals cards Screen reports unplaced on some zone. */
async function unplacedCards(c: SqlClient): Promise<Set<string>> {
  const { rows } = await c.query(
    `SELECT DISTINCT p.moment_id FROM moment_placements p JOIN moments m ON m.id = p.moment_id
     WHERE p.state = 'unplaced' AND m.ended_at IS NULL AND m.rule_id = ANY($1)`,
    [FINALS_RULE_IDS],
  );
  return new Set(rows.map((r) => r.moment_id as string));
}

/**
 * Every 10 s while a card runs or waits: one no longer true ends (Finals off, another season,
 * cancelled), and while the bot gives no answer one Screen leaves unplaced; quiet hours end a card not yet on air; the tournament's window puts one not yet on
 * air aside, and a card set aside starts once the window is over, unless it waited past the
 * class's stale_after. While Moments is off (`moments.enabled`) a card kept aside is dropped: it
 * would be old news once Moments is on again.
 */
export async function finalsTick(
  c: SqlClient,
  engine: Engine,
  now: Date,
  read: FinalsNow | null | undefined,
  on = true,
  rules?: readonly (RuleSettings & { rule_id: string })[],
): Promise<void> {
  const items = await agendaItems(c);
  const quiet = runs(items, "quiet_hours", now.getTime());
  const inWindow = runs(items, "tournament", now.getTime());
  const unseen = read === undefined ? await unplacedCards(c) : new Set<string>();
  const stale = await staleMs(c);
  for (const m of await runningMoments(c, `rule_id = ANY($1)`, [FINALS_RULE_IDS], "skip")) {
    if (untrue(read, m.source.ref ?? null, m.content.news)) {
      await engine.end(c, m, "source_ended", null, now);
      continue;
    }
    // Screen fills a card from its own read of the bot: while the bot gives no answer, a card
    // Screen leaves unplaced would hold the main spot unseen until its class's stale_after.
    if (unseen.has(m.id)) {
      await engine.end(c, m, "stale", null, now);
      continue;
    }
    const champion = m.rule_id === CHAMPION_RULE;
    if (champion && (await championTick(c, engine, m, read, now, stale))) continue;
    if (!quiet && !inWindow) continue;
    // One already on air plays out.
    if (!(await notYetOn(c, m, champion))) continue;
    if (quiet && !champion) await engine.end(c, m, "stale", null, now);
    else if (quiet) {
      // Champions not yet on screen when quiet hours begin come after them (#1724).
      await engine.end(c, m, "preempted", null, now);
      await keep(c, m.source.ref ?? "", { ...asideOf(m), quiet: true });
    } else {
      // Queued when the window opened (behind an announcement, say): not on air yet, so it is
      // kept aside as news that came in the window is, and starts when the window ends.
      await engine.end(c, m, "preempted", null, now);
      await keep(c, m.source.ref ?? "", asideOf(m));
    }
  }
  const { rows } = await c.query(`SELECT ref, data FROM moments_sources WHERE kind = $1`, [PENDING]); // prettier-ignore
  if (rows.length === 0) return;
  const all = rules ?? (await (await import("./rules.js")).loadRules(c));
  for (const row of rows) {
    const season = row.ref as string;
    const card = row.data as Card;
    const s = all.find((r) => r.rule_id === card.rule);
    // Champions wait through quiet hours (kept for them, up to 12 hours), other news does not.
    const waits = card.news === "champions";
    const old = !(now.getTime() - Date.parse(card.at) < (card.quiet === true ? QUIET_KEEP_MS : stale)); // prettier-ignore
    if (
      old ||
      (quiet && !waits) ||
      !on ||
      untrue(read, season, card.news) ||
      s === undefined ||
      !s.enabled
    )
      await keep(c, season, null); // prettier-ignore
    else if (quiet && card.quiet !== true) await keep(c, season, { ...card, quiet: true });
    else if (!inWindow && !quiet) {
      await keep(c, season, null);
      await show(c, engine, s, season, card, read ?? undefined, now);
    }
  }
}
